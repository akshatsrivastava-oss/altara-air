import { el, redisBrowser } from "./insight.js";
export { el };
const features = [
  [
    "Intent Router",
    "⇢",
    "intent-router",
    "Chooses an allowed flight task or blocks an unrelated request before a flight tool runs.",
  ],
  [
    "Agent Memory",
    "◎",
    "agent-memory",
    "Keeps route and filters in this chat. An explicitly saved seat preference carries into a new chat for this traveler.",
  ],
  [
    "Context Gateway",
    "⇄",
    "context-gateway",
    "Exposes a scoped flight-search or trip lookup and records exactly which source supplied the result.",
  ],
  [
    "Lens",
    "◉",
    "lens",
    "Records the turn’s evidence, selected model, operations, outcome, and elapsed time so a presenter can explain the answer.",
  ],
  [
    "Agent Playbooks",
    "▤",
    "agent-playbooks",
    "Returns Altara’s published carry-on answer so travelers hear a consistent policy.",
  ],
  [
    "Agent Mesh",
    "⌁",
    "agent-mesh",
    "Shows ordered booking status events and lets you replay delivery from the last received event.",
  ],
];
function evidence(e) {
  const v = e.output,
    q = v.trip || e.input.query;
  if (e.status === "error")
    return "The turn stopped before a reply could be completed. Retry the message after resolving the error.";
  if (e.component === "Intent Router")
    return v.decision + " · " + v.route + " · " + v.classifier;
  if (v.article)
    return v.article + " · version " + v.version + " · " + v.answer;
  if (v.events)
    return v.events
      .map(
        (x) =>
          "Event " +
          x.seq +
          " · " +
          x.state +
          (x.confirmation ? " · " + x.confirmation : ""),
      )
      .join("\n");
  if (v.evidence)
    return [v.model + " · " + v.elapsedMs + " ms", v.evidence.join(" → ")].join(
      "\n",
    );
  if (v.reason) return v.reason;
  if (v.current)
    return (
      "Quoted " + v.quoted + " → reviewed at " + v.current + " · " + v.rules
    );
  if (v.offers?.length)
    return v.offers.map((o) => o.flight + " · " + o.total).join("\n");
  if (v.sources?.length) return v.sources.map((s) => s.title || s).join("\n");
  if (v.trips)
    return v.trips.length
      ? v.trips.map((t) => t.date + " · " + t.confirmation).join("\n")
      : "No saved demo bookings.";
  const facts = [];
  if (q?.origin || q?.destination)
    facts.push(
      [q.origin || "?", q.destination || "?"].join(" → ") +
        (q.departure ? " · " + q.departure : "") +
        (q.nonstop ? " · nonstop" : ""),
    );
  if ("savedSeat" in v)
    facts.push(
      v.savedSeat
        ? "Saved preference · " + v.savedSeat + " seat"
        : "No saved seat preference",
    );
  if ("previousTurns" in v)
    facts.push(v.previousTurns + " earlier turns in context");
  if (!facts.length && v.offers)
    facts.push("No verified flight offers returned.");
  return facts.join("\n");
}
function tokenCard(event) {
  const t = event.tokenImpact,
    routing = event.component === "Intent Router";
  const card = el("div", null, "token-card");
  card.append(
    el(
      "strong",
      (t.saved ? "≈ " : "") + t.saved.toLocaleString() + " LLM tokens saved",
    ),
    el(
      "p",
      t.skipped
        ? (routing
            ? "The scope rule skipped model classification."
            : "The published policy skipped answer generation.") +
            " This stage used 0 model tokens."
        : t.used != null
          ? "OpenAI reported " +
            t.used.toLocaleString() +
            " tokens for classification."
          : "No bypass was credited. Model usage is unavailable for this stage.",
    ),
  );
  if (t.skipped) {
    const math = el("details", null, "raw");
    math.append(
      el("summary", "How this is estimated"),
      el(
        "p",
        "Estimated " +
          t.estimatedInput +
          " input + " +
          t.estimatedOutput +
          " output tokens for one hypothetical " +
          (routing ? "classification" : "answer") +
          " call, at roughly four UTF-8 bytes per token. " +
          (routing
            ? "Uses the router instructions, schema, question and sample decision."
            : "Uses the question, approved policy and sample answer. Routing usage is counted separately."),
      ),
    );
    card.append(math);
  }
  return card;
}
export function inspector(turn, number, { close, view, changeView }) {
  const wrap = el("div", null, "inside"),
    head = el("header", null, "rail-head");
  const x = el("button", "×", "close-trace");
  x.setAttribute("aria-label", "Close Iris activity");
  x.onclick = close;
  const brand = el("div", null, "rail-brand"),
    logo = el("img");
  // Product mark shown beside “REDIS IRIS” on https://redis.io/iris/.
  logo.src = "/assets/redis-iris.svg";
  logo.alt = "";
  brand.append(logo, el("strong", "Redis"), el("span", "Iris"));
  head.append(
    x,
    brand,
    el("h2", "Agent activity"),
    el(
      "p",
      turn
        ? "Explore the operations behind this answer."
        : "Send a message to see which components take part in the answer.",
    ),
  );
  const body = el("div", null, "rail-body"),
    caption = el("div", null, "rail-caption");
  caption.append(
    el("span", turn ? "Conversation trace" : "Component guide"),
    el(
      "b",
      turn
        ? number
          ? "Turn " + String(number).padStart(2, "0")
          : "Failed turn"
        : "Awaiting a turn",
    ),
  );
  body.append(caption);
  if (turn) {
    const nav = el("div", null, "inspect-views");
    nav.setAttribute("role", "group");
    nav.setAttribute("aria-label", "Inspect turn view");
    for (const [id, label] of [
      ["trace", "Iris activity"],
      ["data", "Redis Insight"],
    ]) {
      const b = el("button", label);
      b.type = "button";
      b.setAttribute("aria-pressed", String(view === id));
      b.onclick = () => changeView(id);
      nav.append(b);
    }
    body.append(nav);
    if (view === "data") {
      body.append(redisBrowser(turn));
      wrap.append(head, body);
      return wrap;
    }
  }
  const entries = turn?.trace || [];
  const active =
    entries.find((e) => e.status === "error" || e.status === "blocked")
      ?.component ||
    [...entries]
      .reverse()
      .find((e) => !["Lens", "Intent Router"].includes(e.component))
      ?.component ||
    "Lens";
  for (const [name, icon, path, why] of features) {
    const events = entries.filter((e) => e.component === name),
      blocked = events.some((e) => e.status === "blocked"),
      failed = events.some((e) => e.status === "error");
    const detail = el(
      "details",
      null,
      "feature" +
        (events.length ? " ran" : "") +
        (blocked ? " blocked" : "") +
        (failed ? " failed" : ""),
    );
    detail.open = Boolean(turn && name === active);
    const summary = el("summary"),
      sym = el("span", icon, "feature-icon");
    sym.setAttribute("aria-hidden", "true");
    summary.append(
      sym,
      el("span", name),
      el(
        "span",
        blocked ? "Blocked" : failed ? "Failed" : events.length ? "Ran" : "",
        "feature-status",
      ),
    );
    const content = el("div", null, "rail-detail");
    content.append(el("p", why));
    for (const e of events) {
      const raw = el("details", null, "raw");
      raw.append(
        el("summary", "Inspect input and output"),
        el(
          "pre",
          JSON.stringify({ input: e.input, output: e.output }, null, 2),
        ),
      );
      content.append(
        el("h3", e.operation),
        el("p", evidence(e), "evidence"),
        raw,
      );
      if (e.tokenImpact) content.insertBefore(tokenCard(e), raw);
      if (name === "Agent Mesh" && e.output.events) {
        const action = el("button", "Replay with interruption", "chat-chip"),
          status = el("p");
        let paused = false;
        action.onclick = () => {
          status.textContent = paused
            ? "Resumed after event 1 · " +
              e.output.events[1].state +
              " · " +
              e.output.events[1].confirmation
            : "Received event 1 · pending. Delivery paused.";
          paused = !paused;
          action.textContent = paused
            ? "Reconnect and resume"
            : "Replay with interruption";
        };
        content.append(action, status);
      }
    }
    const docs = el("a", "Component documentation ↗");
    docs.href =
      "https://redis.io/docs/latest/develop/ai/context-engine/" + path + "/";
    docs.target = "_blank";
    docs.rel = "noopener noreferrer";
    content.append(docs);
    detail.append(summary, content);
    body.append(detail);
  }
  body.append(
    el(
      "p",
      "Iris behaviors run in this local demo. The trace records the app’s operations for each turn.",
      "rail-footer",
    ),
  );
  wrap.append(head, body);
  return wrap;
}
