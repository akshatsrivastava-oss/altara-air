import { el, inspector } from "./iris-demo.js";
import { story, returnStep } from "./story.js";
const $ = (id) => document.getElementById(id);
const tripsPrompt = "Show my trips.";
let state,
  busy = true,
  selected = null,
  pending = null,
  failure = null,
  retryId = null;
let chosenStep = null,
  inspectView = "trace";
const small = matchMedia("(max-width:760px)");
let rehearsal = null;
const api = (path, body) => (rehearsal || serverRequest)(path, body);
async function serverRequest(path, body) {
  const r = await fetch(
    "/api/" + path,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  const data = await r.json();
  if (!r.ok) {
    const error = new Error(data.error || "The request failed.");
    error.code = data.code;
    error.trace = data.trace;
    throw error;
  }
  return data;
}
const button = (text, fn, cls) => {
  const b = el("button", text, cls);
  b.type = "button";
  b.onclick = fn;
  return b;
};
function link(text, url, cls) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return el("span", text);
  }
  if (!["https:", "http:"].includes(u.protocol)) return el("span", text);
  const a = el("a", text, cls);
  a.href = u.href;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  return a;
}
function answerText(node, text, sources) {
  // OpenAI web search can return inline Markdown citations; link only URLs in its annotations.
  const allowed = new Set((sources || []).map((s) => s.url));
  let cursor = 0;
  for (const m of text.matchAll(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g)) {
    node.append(document.createTextNode(text.slice(cursor, m.index)));
    node.append(
      allowed.has(m[2]) ? link(m[1], m[2]) : document.createTextNode(m[1]),
    );
    cursor = m.index + m[0].length;
  }
  node.append(document.createTextNode(text.slice(cursor)));
}
function controls() {
  for (const n of document.querySelectorAll(
    "#composer button,#composer textarea,.starter-grid button,#my-trips,#apply,#new-chat,#mode-demo,#mode-live,#story-step,.offer button,.turn .chat-chip",
  ))
    n.disabled = busy || !state;
  $("preferences").disabled = !state;
  $("reconnect").disabled = busy;
  $("send").disabled = busy || !state || !$("prompt").value.trim();
  $("messages").setAttribute("aria-busy", String(busy));
}
function drawInspector() {
  const t =
    selected === "error"
      ? failure
      : state?.turns.find((t) => t.id === selected);
  const number = t && t !== failure ? state.turns.indexOf(t) + 1 : 0;
  const target = small.matches ? $("mobile-inspector") : $("inspector");
  const panel = inspector(t, number, {
    close: () => $("trace-dialog").close(),
    view: inspectView,
    changeView: (view) => {
      inspectView = view;
      drawInspector();
      target
        .querySelector('.inspect-views [aria-pressed="true"]')
        ?.focus({ preventScroll: true });
    },
  });
  target.replaceChildren(panel);
  if (!small.matches && $("trace-dialog").open) $("trace-dialog").close();
}
function inspect(id, open = false) {
  if (id !== selected || open) inspectView = "trace";
  selected = id;
  drawInspector();
  if (open && small.matches && !$("trace-dialog").open)
    $("trace-dialog").showModal();
}
function drawTurn(t, index) {
  const wrap = el("article", null, "turn");
  wrap.setAttribute("aria-label", "Turn " + (index + 1));
  if (t.storyStep === returnStep)
    wrap.append(el("p", "Maya’s return visit", "visit-break"));
  wrap.append(el("div", t.message, "bubble user"));
  const title = el("div", null, "agent-title"),
    mark = el("span", null, "wing");
  mark.setAttribute("aria-hidden", "true");
  title.append(mark, "Altara concierge");
  wrap.append(title);
  const answer = el("div", null, "bubble answer");
  answerText(answer, t.answer, t.sources);
  wrap.append(answer);
  if (t.offers.length) {
    const list = el("div", null, "offer-list");
    for (const [i, o] of t.offers.entries()) {
      const card = el("div", null, "offer"),
        legs = el("div", null, "legs");
      for (const l of o.itinerary)
        legs.append(
          el(
            "b",
            l.from +
              " " +
              l.depart +
              " → " +
              l.to +
              " " +
              l.arrive +
              (l.arrivalDate && l.arrivalDate !== l.date
                ? " (" + l.arrivalDate + ")"
                : ""),
          ),
          el(
            "small",
            l.date +
              " · " +
              l.flight +
              " · " +
              (l.stops
                ? l.stops + " stop" + (l.stops > 1 ? "s" : "")
                : "Nonstop"),
          ),
        );
      card.append(legs, el("small", o.airline));
      // Historic offers remain readable. Actions apply only to the search which produced the current list.
      const latestSearch = [...state.turns]
        .reverse()
        .find((x) =>
          x.trace.some((e) => e.operation === "Update the current trip"),
        );
      if (t.mode === "demo" && latestSearch?.id === t.id) {
        const b = button(o.total, () => send("Review option " + (i + 1) + "."));
        b.append(el("span", "Review fare ↗"));
        card.append(b);
      } else card.append(el("strong", o.total));
      list.append(card);
    }
    wrap.append(list);
  }
  if (t.sources?.length) {
    const refs = el("div", null, "sources");
    refs.setAttribute("aria-label", "Search sources");
    for (const [i, s] of t.sources.entries())
      refs.append(link(i + 1 + ". " + s.title, s.url));
    wrap.append(refs);
  }
  if (t.link)
    wrap.append(link("Open dated flight search ↗", t.link, "live-link"));
  const footer = el("footer");
  if (t.offerToBook && index === state.turns.length - 1)
    footer.append(
      button(
        "Confirm demo booking",
        () => send("Confirm the demo booking."),
        "chat-chip",
      ),
    );
  footer.append(
    button(
      "Inspect turn " + (index + 1) + " ↗",
      () => inspect(t.id, true),
      "inspect-btn",
    ),
  );
  const labels = [
    t.source,
    t.engine === "none" ? "Local scope rule" : t.engine,
  ].filter(Boolean);
  if (labels.length)
    footer.append(el("span", labels.join(" · "), "source-tag"));
  wrap.append(footer);
  if (story[t.storyStep])
    wrap.append(el("p", story[t.storyStep][2], "presenter-cue"));
  return wrap;
}
function populateStep(step, text) {
  chosenStep = state.mode === "demo" && story[step] ? step : null;
  $("story-step").value = chosenStep == null ? "custom" : String(chosenStep);
  $("step-count").textContent =
    chosenStep == null
      ? "Story questions"
      : "Step " + (chosenStep + 1) + " of " + story.length;
  $("prompt").value = text ?? (chosenStep == null ? "" : story[chosenStep][1]);
  controls();
}
function saveDraft() {
  try {
    sessionStorage.setItem(
      "altara-draft:" + state.chat,
      JSON.stringify({
        step: chosenStep,
        text: $("prompt").value,
        turn: state.turns.at(-1)?.id || null,
      }),
    );
  } catch {}
}
function restoreDraft() {
  let draft;
  try {
    draft = JSON.parse(sessionStorage.getItem("altara-draft:" + state.chat));
  } catch {}
  if (draft && draft.turn === (state.turns.at(-1)?.id || null))
    populateStep(draft.step, draft.text);
  else populateStep(state.storyStep);
}
function draftText(text) {
  populateStep(null, text);
  saveDraft();
  $("prompt").focus();
}
function selectNavigation(showTrips) {
  const current = $(showTrips ? "my-trips" : "flight-concierge");
  document
    .querySelector(".bar nav [aria-current]")
    ?.removeAttribute("aria-current");
  current.setAttribute("aria-current", "location");
  history.replaceState(
    { ...history.state, tripsChat: showTrips ? state.chat : null },
    "",
  );
}
function render() {
  const guided = state.mode === "demo";
  $("rehearsal-notice").hidden = !rehearsal;
  if (rehearsal)
    $("rehearsal-status").textContent = state.savedInTab
      ? "Redis is unavailable. You can rehearse Maya’s story in this tab."
      : "Redis and browser storage are unavailable. This rehearsal lasts until you reload.";
  $("mode-demo").setAttribute("aria-pressed", String(guided));
  $("mode-live").setAttribute("aria-pressed", String(!guided));
  $("story-picker").hidden = !guided;
  $("live-starters").hidden = guided;
  $("demo-highlights").hidden = !guided;
  $("welcome-title").textContent = guided ? "Fly with Maya." : "Where to next?";
  $("welcome-copy").textContent = guided
    ? "Help Maya choose a flight to San Francisco. Edit and send her first question below to start the story."
    : "Tell me your route, dates, and what matters to you. We’ll find your flight together.";
  $("source-label").textContent =
    state.mode === "demo" ? "Demo schedule" : "Live search";
  if (rehearsal) $("model-label").textContent = "Browser rehearsal · sample data";
  else $("model-label").textContent = state.turns.at(-1)?.engine === "Local rehearsal"
    ? "Local rehearsal · model unavailable"
    : "OpenAI · " + state.model + (state.serviceTier === "fast" ? " · Fast" : "");
  $("live-caption").textContent = rehearsal
    ? "Live flight search requires a connection to the chat service."
    : state.liveSource === "Live web research"
      ? "Research current flight information with linked web sources."
      : state.liveSource + " supplies dated flight offers.";
  $("saved-seat").textContent = state.seat
    ? "Saved for future chats · " + state.seat + " seat"
    : "No seat preference saved for future chats.";
  const nodes = state.turns.map(drawTurn);
  if (pending) {
    const row = el("div", null, "turn");
    row.append(el("div", pending, "bubble user"));
    nodes.push(row);
  }
  $("messages").replaceChildren(...nodes);
  $("welcome").hidden = Boolean(nodes.length);
  drawInspector();
  controls();
}
function scrollEnd() {
  requestAnimationFrame(() => {
    $("chatbody").scrollTop = $("chatbody").scrollHeight;
  });
}
function showLatestAnswer() {
  requestAnimationFrame(() => {
    const log = $("chatbody"),
      turn = $("messages").lastElementChild;
    if (turn)
      log.scrollTop +=
        turn.getBoundingClientRect().top - log.getBoundingClientRect().top - 12;
  });
}
function feedback(message) {
  $("feedback").replaceChildren(document.createTextNode(message || ""));
}
function openPrefs() {
  if (!state) return;
  document.querySelector(
    'input[name="mode"][value="' + state.mode + '"]',
  ).checked = true;
  $("prefs").showModal();
}
async function send(raw, step = null) {
  const message = raw.trim();
  if (!message || busy || !state) return;
  selectNavigation(message === tripsPrompt);
  const id = retryId?.message === message ? retryId.id : crypto.randomUUID();
  retryId = { message, id };
  const originalDraft = $("prompt").value;
  busy = true;
  pending = message;
  failure = null;
  $("prompt").value = "";
  feedback("Checking your request…");
  render();
  scrollEnd();
  let completed = false;
  try {
    state = await api("chat", {
      message,
      requestId: id,
      storyStep: step,
      chat: state.chat,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
    retryId = null;
    selected = state.turns.at(-1).id;
    inspectView = "trace";
    if (step != null) {
      populateStep(state.storyStep);
      saveDraft();
    } else {
      populateStep(chosenStep, raw === originalDraft ? "" : originalDraft);
      saveDraft();
    }
    feedback(
      step === story.length - 1
        ? "Maya’s story is complete."
        : "Reply received.",
    );
    completed = true;
  } catch (e) {
    $("prompt").value = message;
    failure = { message, trace: e.trace || [] };
    selected = "error";
    feedback(e.message + " ");
    $("feedback").append(button("Retry", () => send(message, step), "retry"));
    if (state.mode === "live")
      $("feedback").append(
        button("Use demo schedule", () => changeMode("demo"), "retry"),
      );
  } finally {
    busy = false;
    pending = null;
    render();
    if (completed) showLatestAnswer();
    else scrollEnd();
    if (!small.matches) $("prompt").focus();
  }
  if (completed) {
    const last = selected;
    setTimeout(() => {
      if (
        selected === last &&
        !busy &&
        $("feedback").textContent === "Reply received."
      )
        feedback("");
    }, 2200);
  }
}
async function changeMode(mode, reset = false) {
  if (busy || !state) return false;
  if (!reset && state.mode === mode) return true;
  saveDraft();
  busy = true;
  controls();
  try {
    if (rehearsal && mode === "live") {
      let hosted = await serverRequest("state");
      if (hosted.mode !== mode)
        hosted = await serverRequest("mode", { chat: hosted.chat, mode });
      state = hosted;
      rehearsal = null;
    } else {
      state = await api(reset ? "new" : "mode", { chat: state.chat, mode });
    }
    const url = new URL(location.href);
    if (url.searchParams.has("mode")) {
      url.searchParams.set("mode", state.mode);
      history.replaceState(null, "", url);
    }
    selected = state.turns.at(-1)?.id ?? null;
    inspectView = "trace";
    failure = null;
    retryId = null;
    restoreDraft();
    selectNavigation(false);
    feedback(reset ? "New conversation started." : "");
    return true;
  } catch (e) {
    feedback(rehearsal && mode === "live" && isStoreError(e)
      ? "Live search is unavailable until Redis reconnects. You can continue Maya’s rehearsal here."
      : e.message);
    return false;
  } finally {
    busy = false;
    render();
    if (state.turns.length) showLatestAnswer();
    else $("chatbody").scrollTop = 0;
  }
}
const isStoreError = (error) => /^REDIS_[A-Z]+$/.test(error.code);
async function init() {
  const retryingRehearsal = Boolean(rehearsal);
  busy = true;
  feedback("Connecting to your chat…");
  controls();
  try {
    const requested = new URLSearchParams(location.search).get("mode");
    try {
      state = await serverRequest("state");
      rehearsal = null;
    } catch (error) {
      if (requested === "live" || (!rehearsal && !isStoreError(error))) throw error;
      const { openRehearsal } = await import("./browser-rehearsal.js");
      rehearsal ??= openRehearsal();
      state = await rehearsal("state");
    }
    if (!rehearsal && ["demo", "live"].includes(requested) && state.mode !== requested) {
      state = await serverRequest("mode", { chat: state.chat, mode: requested });
    }
    let legacy;
    try {
      if (!localStorage.getItem("altara-chat-imported"))
        legacy = JSON.parse(localStorage.getItem("altara-air-demo-v1"));
    } catch {}
    if (legacy && !rehearsal) {
      state = await api("import", { chat: state.chat, legacy });
      try {
        localStorage.setItem("altara-chat-imported", "1");
      } catch {}
    }
    selected = state.turns.at(-1)?.id || null;
    busy = false;
    restoreDraft();
    selectNavigation(history.state?.tripsChat === state.chat);
    feedback(rehearsal && retryingRehearsal ? "Still unable to reconnect. Your rehearsal is open." : "");
    render();
    if (state.turns.length) scrollEnd();
  } catch (error) {
    state = null;
    busy = false;
    feedback(
      isStoreError(error)
        ? `Chat is temporarily unavailable. ${error.message} (${error.code}) `
        : "Couldn’t open your chat. Check your connection and try again. ",
    );
    $("feedback").append(
      button("Retry connection", init, "retry"),
      " ",
      link("Watch Maya’s demo (2:25)", $("demo-video").href, "retry"),
    );
    if (isStoreError(error)) {
      const demo = el("a", "Open Maya’s rehearsal", "retry");
      demo.href = "?mode=demo";
      $("feedback").append(" ", demo);
    }
    controls();
    drawInspector();
  }
}
$("composer").onsubmit = (e) => {
  e.preventDefault();
  send($("prompt").value, chosenStep);
};
$("prompt").oninput = () => {
  controls();
  saveDraft();
};
$("prompt").onkeydown = (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing && !small.matches) {
    e.preventDefault();
    send($("prompt").value, chosenStep);
  }
};
for (const b of document.querySelectorAll("[data-prompt]"))
  b.onclick = () => draftText(b.dataset.prompt);
for (const b of document.querySelectorAll("[data-step]"))
  b.onclick = () => {
    populateStep(Number(b.dataset.step));
    saveDraft();
    $("prompt").focus();
  };
$("flight-concierge").onclick = () => {
  if (!state) return;
  selectNavigation(false);
  $("prompt").focus();
};
$("my-trips").onclick = () => send(tripsPrompt);
$("new-chat").onclick = () => changeMode(state.mode, true);
$("mode-demo").onclick = () => changeMode("demo");
$("mode-live").onclick = () => changeMode("live");
$("reconnect").onclick = init;
$("story-step").onchange = () => {
  const value = $("story-step").value;
  populateStep(value === "custom" ? null : Number(value));
  saveDraft();
  $("prompt").focus();
};
$("preferences").onclick = openPrefs;
$("apply").onclick = () => {
  const mode = document.querySelector('input[name="mode"]:checked').value;
  $("prefs").close();
  if (mode !== state.mode) changeMode(mode);
};
for (const b of document.querySelectorAll("[data-close]"))
  b.onclick = () => $(b.dataset.close).close();
$("mobile-trace").onclick = () => inspect(selected, true);
small.addEventListener("change", drawInspector);
for (const [i, [name, prompt, cue]] of story.entries()) {
  const option = el("option", name);
  option.value = String(i);
  $("story-step").append(option);
  const item = el("li");
  item.append(
    el("strong", name),
    el("p", prompt),
    el("small", cue),
    button(
      "Use this prompt",
      async () => {
        if (busy) return;
        $("prefs").close();
        if (!(await changeMode("demo"))) return;
        populateStep(i);
        saveDraft();
        $("prompt").focus();
      },
      "inspect-btn",
    ),
  );
  $("story").append(item);
}
const own = el("option", "Ask your own question");
own.value = "custom";
$("story-step").append(own);
controls();
init();
