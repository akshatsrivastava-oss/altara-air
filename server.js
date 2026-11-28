import http from "node:http";
import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
import { readFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, extname } from "node:path";
import { model, serviceTier, openAI, attachTokenImpact } from "./openai.js";
import { newChat, newTraveler, runTurn } from "./turns.js";
import { story, returnStep } from "./story.js";

const root = fileURLToPath(new URL(".", import.meta.url));
const dataDir = process.env.ALTARA_DATA_DIR || join(root, ".local");
mkdirSync(dataDir, { recursive: true, mode: 0o700 });
const db = new DatabaseSync(join(dataDir, "travelers.sqlite"));
db.exec(
  "CREATE TABLE IF NOT EXISTS travelers (id TEXT PRIMARY KEY, data TEXT NOT NULL)",
);
const read = db.prepare("SELECT data FROM travelers WHERE id=?");
const save = db.prepare(
  "INSERT OR REPLACE INTO travelers(id,data) VALUES (?,?)",
);
const keyFile = join(root, "..", ".altara-private", "openai.key");
const key =
  process.env.OPENAI_API_KEY ||
  (existsSync(keyFile) ? readFileSync(keyFile, "utf8").trim() : "");
const token = process.env.DUFFEL_ACCESS_TOKEN;
const ai = openAI(key),
  busy = new Set(),
  bursts = new Map();
const allowed = new Map([
  ["/", "index.html"],
  ["/index.html", "index.html"],
  ["/app.js", "app.js"],
  ["/styles.css", "styles.css"],
  ["/iris-demo.js", "iris-demo.js"],
]);
allowed.set("/story.js", "story.js");
allowed.set("/insight.js", "insight.js");
for (const name of readdirSync(join(root, "assets")))
  if (/\.(woff2|jpg|png|pdf|txt)$/.test(name))
    allowed.set("/assets/" + name, "assets/" + name);
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".pdf": "application/pdf",
  ".woff2": "font/woff2",
  ".txt": "text/plain",
};
const send = (res, status, body) => {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(body));
};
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
async function bodyOf(req) {
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 24000) throw new Error("Request is too large.");
  }
  return JSON.parse(body);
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
const server = http.createServer(async (req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  );
  let owner,
    locked = false;
  try {
    const path = new URL(req.url, "http://localhost").pathname;
    if (req.method === "GET" && allowed.has(path)) {
      const file = allowed.get(path);
      res.writeHead(200, {
        "Content-Type": types[extname(file)],
        "Cache-Control": "no-cache",
      });
      res.end(readFileSync(join(root, file)));
      return;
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
      return send(res, 404, { error: "Page not found." });
    const method = path === "/api/state" ? "GET" : "POST";
    if (req.method !== method)
      return send(res, 405, { error: "Unsupported method." });
    if (
      method === "POST" &&
      (!req.headers["content-type"]?.startsWith("application/json") ||
        (req.headers.origin &&
          new URL(req.headers.origin).host !== req.headers.host))
    )
      return send(res, 403, {
        error: "Send this request from the Altara app.",
      });
    owner = /(?:^|;\s*)altara_traveler=([\da-f]{48})(?:;|$)/.exec(
      req.headers.cookie || "",
    )?.[1];
    const row = owner && read.get(owner);
    let t;
    if (!row) {
      if (method !== "GET")
        return send(res, 409, {
          error: "Your session has expired. Reload to start a new chat.",
        });
      owner = randomBytes(24).toString("hex");
      t = newTraveler();
      save.run(owner, JSON.stringify(t));
      res.setHeader(
        "Set-Cookie",
        "altara_traveler=" +
          owner +
          "; HttpOnly; Path=/; SameSite=Strict; Max-Age=31536000" +
          (req.socket.encrypted || process.env.ALTARA_HTTPS === "1"
            ? "; Secure"
            : ""),
      );
    } else t = JSON.parse(row.data);
    if (method === "GET") return send(res, 200, clientState(t));
    if (busy.has(owner))
      return send(res, 409, {
        error: "A turn is already running. Please wait and retry.",
      });
    busy.add(owner);
    locked = true;
    let b;
    try {
      b = await bodyOf(req);
    } catch {
      return send(res, 400, { error: "Invalid request." });
    }
    // A retried first message in a return visit still carries the prior chat ID.
    if (
      path === "/api/chat" &&
      t.chat.previousChatId &&
      b?.chat === t.chat.previousChatId &&
      t.chat.turns[0]?.id === b.requestId
    )
      return send(res, 200, clientState(t));
    if (!b || b.chat !== t.chat.id)
      return send(res, 409, {
        error: "This conversation changed in another tab. Reload to continue.",
      });
    if (path === "/api/new" || path === "/api/mode") {
      if (!["live", "demo"].includes(b.mode))
        return send(res, 400, { error: "Choose a flight source." });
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
        return send(res, 400, {
          error: "Type a message of up to 1,800 characters.",
        });
      const prior = t.chat.turns.find((turn) => turn.id === b.requestId);
      if (prior) return send(res, 200, clientState(t));
      const now = Date.now(),
        address = req.socket.remoteAddress;
      for (const [ip, bucket] of bursts)
        if (now - bucket.start >= 60000) bursts.delete(ip);
      const bucket = bursts.get(address) || { start: now, count: 0 };
      bursts.set(address, bucket);
      if (++bucket.count > 24)
        return send(res, 429, {
          error: "Please wait a minute before sending more messages.",
        });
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
        return send(res, 400, { error: "Choose a valid guided story step." });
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
    save.run(owner, JSON.stringify(t));
    send(res, 200, clientState(t));
  } catch (error) {
    // Only expected provider messages reach the client. Provider error bodies can contain credentials.
    const publicMessage =
      /^(OpenAI|The (?:server's OpenAI|flight supplier|model)|Set OPENAI_API_KEY|This OpenAI)/.test(
        error.message,
      )
        ? error.message
        : "This turn could not be completed. Please retry.";
    send(res, 502, { error: publicMessage, trace: error.trace || [] });
  } finally {
    if (locked) busy.delete(owner);
  }
});
const host = process.env.HOST || "127.0.0.1",
  port = Number(process.env.PORT || 3417);
server.listen(port, host, () =>
  console.log(
    "Altara Air listening at http://" + host + ":" + server.address().port,
  ),
);
