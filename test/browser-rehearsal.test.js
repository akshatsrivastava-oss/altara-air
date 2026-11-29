import assert from "node:assert/strict";
import test from "node:test";
import { openRehearsal } from "../browser-rehearsal.js";
import { story } from "../story.js";

test("a tab can rehearse Maya's story through a Redis outage and reload", async (t) => {
  const storage = new Map();
  const original = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: {
      getItem: (key) => storage.get(key),
      setItem: (key, value) => storage.set(key, value),
    },
  });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "sessionStorage", original);
    else delete globalThis.sessionStorage;
  });
  const practice = openRehearsal();
  let state;
  for (const [storyStep, [, message]] of story.entries())
    state = await practice("chat", { message, storyStep, requestId: crypto.randomUUID() });
  const answers = state.turns.map((turn) => turn.answer);
  const reference = answers[7].match(/AT-[0-9A-F]{6}/)[0];
  assert.match(answers[9], /window/);
  assert.ok(answers[10].includes(reference));
  const reloaded = openRehearsal();
  assert.deepEqual(await reloaded("state"), state);
  assert.equal((await reloaded("new")).turns.length, 0);
  state = await reloaded("chat", { message: "Show my trips.", requestId: crypto.randomUUID() });
  assert.ok(state.turns[0].answer.includes(reference));
  assert.equal(state.seat, "window");
  await assert.rejects(reloaded("mode", { mode: "live" }), /needs a connection/);
});
