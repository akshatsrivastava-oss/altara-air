import { appendTurn, conversationState, newChat, newTraveler } from "./turns.js";

// This tab's rehearsal never reads or writes the traveler's hosted session.
export function openRehearsal() {
  const key = "altara-browser-rehearsal-v1";
  let traveler;
  try {
    const saved = JSON.parse(sessionStorage.getItem(key));
    if (saved?.chat?.mode === "demo" && Array.isArray(saved.chat.turns) &&
        Array.isArray(saved.trips)) traveler = saved;
  } catch {}
  traveler ??= newTraveler("demo");

  return async function request(path, body) {
    if (path === "chat") {
      if (!traveler.chat.turns.some((t) => t.id === body.requestId)) {
        const next = structuredClone(traveler);
        await appendTurn(next, body.message, body.storyStep, {
          today: new Intl.DateTimeFormat("en-CA", {
            year: "numeric", month: "2-digit", day: "2-digit",
          }).format(new Date()),
          requestId: body.requestId,
        });
        traveler = next;
      }
    } else if (path === "new") {
      traveler.chat = newChat("demo");
    } else if (path !== "state") {
      throw new Error("This action needs a connection to the chat service.");
    }
    let savedInTab = true;
    try {
      sessionStorage.setItem(key, JSON.stringify(traveler));
    } catch {
      savedInTab = false;
    }
    return { ...conversationState(traveler), savedInTab };
  };
}
