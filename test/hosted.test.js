import test from "node:test";
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { createClient } from "@redis/client";
import { story } from "../story.js";

const url = process.env.ALTARA_TEST_REDIS_URL;
test(
  "Vercel instances share Maya’s booking, retries and rate limit",
  { skip: !url, timeout: 30000 },
  async (t) => {
    const environment = "test-" + randomUUID();
    const db = createClient({ url });
    await db.connect();
    t.after(async () => {
      for await (const keys of db.scanIterator({
        MATCH: "altara:" + environment + ":*",
      }))
        for (const key of keys) await db.del(key);
      await db.quit();
    });
    async function startServer(args = []) {
      const child = fork(
        new URL("./fixtures/hosted-server.js", import.meta.url),
        args,
        {
          env: {
            ...process.env,
            REDIS_URL: url,
            VERCEL_ENV: environment,
            OPENAI_API_KEY: "",
            DUFFEL_ACCESS_TOKEN: "",
          },
        },
      );
      t.after(() => child.kill());
      const [port] = await once(child, "message");
      return "http://127.0.0.1:" + port;
    }
    const a = await startServer(),
      b = await startServer(["--rewrite"]);
    const init = await fetch(a + "/api/state");
    assert.equal(init.status, 200);
    const cookieHeader = init.headers.get("set-cookie");
    assert.match(cookieHeader, /; Secure/);
    const cookie = cookieHeader.split(";")[0];
    let state = await init.json();
    function post(base, body) {
      return fetch(base + "/api/chat", {
        method: "POST",
        headers: {
          cookie,
          "Content-Type": "application/json",
          "x-vercel-forwarded-for": "192.0.2.4",
        },
        body: JSON.stringify(body),
      });
    }
    let confirmation;
    for (const [step, [, message]] of story.entries()) {
      const body = {
        chat: state.chat,
        message,
        storyStep: step,
        requestId: randomUUID(),
      };
      if (step === 7) {
        const pair = await Promise.all([post(a, body), post(b, body)]);
        assert.ok(pair.some((r) => r.status === 200));
        assert.ok(pair.every((r) => r.status === 200 || r.status === 409));
      }
      const response = await post(step % 2 ? a : b, body);
      state = await response.json();
      assert.equal(response.status, 200, `Step ${step + 1}: ${state.error}`);
      assert.equal(state.storyStep, step + 1);
      assert.equal(
        state.turns.filter((turn) => turn.id === body.requestId).length,
        1,
      );
      if (step === 7) {
        confirmation = state.turns.at(-1).answer.match(/AT-[A-F0-9]{6}/)?.[0];
        assert.ok(confirmation);
      }
    }
    assert.equal(state.seat, "window");
    assert.match(state.turns.at(-1).answer, new RegExp(confirmation));
    const fresh = await startServer();
    const resumed = await (
      await fetch(fresh + "/api/state", { headers: { cookie } })
    ).json();
    assert.deepEqual(resumed, state);
    for (let i = story.length; i <= 24; i++) {
      const response = await post(i % 2 ? a : fresh, {
        chat: state.chat,
        message: "Recommend a restaurant.",
        requestId: randomUUID(),
      });
      assert.equal(response.status, i === 24 ? 429 : 200);
    }
  },
);
