import { RedisSessionError } from "./redis-failure.js";
import { randomBytes, randomUUID } from "node:crypto";
import { model, serviceTier, openAI, attachTokenImpact } from "./openai.js";
import { newChat, newTraveler, runTurn } from "./turns.js";
import { story, returnStep } from "./story.js";

const send = (res, status, body) => {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(body));
};
async function bodyOf(req) {
  // Vercel can supply a parsed body. The standalone server supplies a stream.
  if (req.body !== undefined) {
    const value =
      typeof req.body === "string" ? req.body : JSON.stringify(req.body);
    if (Buffer.byteLength(value) > 24000)
      throw new Error("Request is too large.");
    return JSON.parse(value);
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 24000) throw new Error("Request is too large.");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
function migrate(traveler, legacy) {
  if (traveler.migrated) return;
  traveler.migrated = true;
  if (!traveler.seat && ["window", "aisle"].includes(legacy?.seatPreference))
    traveler.seat = legacy.seatPreference;
  for (const trip of (Array.isArray(legacy?.trips) ? legacy.trips : []).slice(
    -30,
  )) {
    if (
      !/^DEMO-[A-F0-9]{8}$/.test(trip?.reference) ||
      !trip.search ||
      !/^[A-Z]{3}$/.test(trip.search.origin) ||
      !/^[A-Z]{3}$/.test(trip.search.destination) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(trip.search.departure) ||
      !Number.isFinite(trip.total)
    )
      continue;
    traveler.trips.push({
      key: trip.reference,
      confirmation: trip.reference,
      label: trip.search.origin + " → " + trip.search.destination,
      date: trip.search.departure,
      total: "$" + trip.total,
    });
  }
}
export function createApi({ store, key, token, hosted = false }) {
  const ai = openAI(key);
  const clientState = (t) => ({
    chat: t.chat.id,
    mode: t.chat.mode,
    seat: t.seat,
    turns: [...(t.chat.previousVisit || []), ...t.chat.turns].map((turn) =>
      attachTokenImpact(turn),
    ),
    storyStep: t.chat.storyStep ?? 0,
    model,
    serviceTier,
    ready: Boolean(key),
    liveSource: token
      ? token.startsWith("duffel_test_")
        ? "Duffel test inventory"
        : "Duffel airline offers"
      : "Live web research",
  });
  async function dispatch(req, res) {
    let owner, lease;
    try {
      const url = new URL(req.url, "http://localhost");
      let path = url.pathname;
      if (hosted && decodeURIComponent(path) === "/api/[action]") {
        path = "/api/" + (url.searchParams.get("action") || req.query?.action);
      }
      if (
        ![
          "/api/state",
          "/api/chat",
          "/api/new",
          "/api/mode",
          "/api/import",
        ].includes(path)
      )
        return [404, { error: "Page not found." }];
      const method = path === "/api/state" ? "GET" : "POST";
      if (req.method !== method) return [405, { error: "Unsupported method." }];
      if (
        method === "POST" &&
        (!req.headers["content-type"]?.startsWith("application/json") ||
          (req.headers.origin &&
            new URL(req.headers.origin).host !== req.headers.host))
      )
        return [
          403,
          {
            error: "Send this request from the Altara app.",
          },
        ];
      owner = /(?:^|;\s*)altara_traveler=([\da-f]{48})(?:;|$)/.exec(
        req.headers.cookie || "",
      )?.[1];
      if (owner && method === "POST") {
        const candidate = randomUUID();
        if (!(await store.lock(owner, candidate)))
          return [
            409,
            { error: "A turn is already running. Please wait and retry." },
          ];
        lease = candidate;
      }
      const row = owner && (await store.read(owner));
      let t;
      if (!row) {
        if (method !== "GET")
          return [
            409,
            {
              error: "Your session has expired. Reload to start a new chat.",
            },
          ];
        owner = randomBytes(24).toString("hex");
        t = newTraveler();
        await store.create(owner, JSON.stringify(t));
        res.setHeader(
          "Set-Cookie",
          "altara_traveler=" +
            owner +
            "; HttpOnly; Path=/; SameSite=Strict; Max-Age=31536000" +
            (hosted || req.socket.encrypted || process.env.ALTARA_HTTPS === "1"
              ? "; Secure"
              : ""),
        );
      } else t = JSON.parse(row);
      if (method === "GET") return [200, clientState(t)];
      let b;
      try {
        b = await bodyOf(req);
      } catch {
        return [400, { error: "Invalid request." }];
      }
      // A retried first message in a return visit still carries the prior chat ID.
      if (
        path === "/api/chat" &&
        t.chat.previousChatId &&
        b?.chat === t.chat.previousChatId &&
        t.chat.turns[0]?.id === b.requestId
      )
        return [200, clientState(t)];
      if (!b || b.chat !== t.chat.id)
        return [
          409,
          {
            error:
              "This conversation changed in another tab. Reload to continue.",
          },
        ];
      if (path === "/api/new" || path === "/api/mode") {
        if (!["live", "demo"].includes(b.mode))
          return [400, { error: "Choose a flight source." }];
        if (t.chat.mode !== b.mode) {
          const previous = t.chat;
          t.chat = t.otherChat?.mode === b.mode ? t.otherChat : newChat(b.mode);
          t.otherChat = previous;
        }
        if (path === "/api/new") t.chat = newChat(b.mode);
      } else if (path === "/api/import") migrate(t, b.legacy);
      else {
        const message = typeof b.message === "string" ? b.message.trim() : "";
        if (
          !message ||
          message.length > 1800 ||
          !/^[\da-f-]{36}$/i.test(b.requestId)
        )
          return [
            400,
            {
              error: "Type a message of up to 1,800 characters.",
            },
          ];
        const prior = t.chat.turns.find((turn) => turn.id === b.requestId);
        if (prior) return [200, clientState(t)];
        const address =
          (hosted && req.headers["x-vercel-forwarded-for"]) ||
          req.socket.remoteAddress ||
          "unknown";
        if (!(await store.allowRequest(address)))
          return [
            429,
            {
              error: "Please wait a minute before sending more messages.",
            },
          ];
        let today;
        try {
          today = new Intl.DateTimeFormat("en-CA", {
            timeZone: b.timeZone || "UTC",
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
          }).format(new Date());
        } catch {
          today = new Date().toISOString().slice(0, 10);
        }
        const step = b.storyStep;
        if (
          step != null &&
          (t.chat.mode !== "demo" || !Number.isInteger(step) || !story[step])
        ) {
          return [400, { error: "Choose a valid guided story step." }];
        }
        if (step === returnStep) {
          const previous = t.chat;
          t.chat = newChat("demo");
          t.chat.previousChatId = previous.id;
          t.chat.previousVisit = [
            ...(previous.previousVisit || []),
            ...previous.turns,
          ].slice(-45);
        }
        const output = await runTurn(t, message, {
          ai,
          token,
          today,
          requestId: b.requestId,
        });
        if (step != null) {
          output.storyStep = step;
          t.chat.storyStep = step + 1;
        }
        t.chat.turns.push(output);
        t.chat.turns = t.chat.turns.slice(-45);
      }
      if (!(await store.save(owner, lease, JSON.stringify(t))))
        return [409, { error: "This session changed. Reload and retry." }];
      return [200, clientState(t)];
    } finally {
      if (lease) await store.unlock(owner, lease);
    }
  }
  return async function handleApi(req, res) {
    try {
      const [status, payload] = await dispatch(req, res);
      send(res, status, payload);
    } catch (error) {
      if (error instanceof RedisSessionError) {
        console.warn("Altara session store:", error.code);
        send(res, 503, { error: error.message, code: error.code });
        return;
      }
      // Only expected provider messages reach the client. Provider error bodies can contain credentials.
      const publicMessage =
        /^(OpenAI|The (?:server's OpenAI|flight supplier|model)|Set OPENAI_API_KEY|This OpenAI)/.test(
          error.message,
        )
          ? error.message
          : "This turn could not be completed. Please retry.";
      send(res, 502, { error: publicMessage, trace: error.trace || [] });
    }
  };
}
