import test from "node:test";
import assert from "node:assert/strict";
import { model, openAI } from "../openai.js";
import { newTraveler, newChat, runTurn } from "../turns.js";
import { duffelOffers } from "../flights.js";

const today = "2026-11-28",
  search = {
    route: "search",
    origin: "JFK",
    destination: "SFO",
    departure: "2026-12-04",
  };
const turn = (t, message, ai, extra = {}) =>
  runTurn(t, message, { ai, today, requestId: crypto.randomUUID(), ...extra });
const unavailable = {
  async plan() {
    throw new Error("OpenAI reports no available credit.");
  },
};
test("real Responses request and web tool contract produce a sourced, live-mode search", async () => {
  let calls = 0;
  const ai = openAI("test", async (url, options) => {
    assert.equal(url, "https://api.openai.com/v1/responses");
    const body = JSON.parse(options.body);
    assert.equal(body.store, false);
    assert.equal(body.model, process.env.OPENAI_MODEL || "gpt-6.1-sol");
    assert.equal(body.service_tier, model === "gpt-6.1-sol" ? "fast" : undefined);
    calls++;
    const text = (txt, annotations = []) => ({
      type: "message",
      content: [{ type: "output_text", text: txt, annotations }],
    });
    if (calls === 1) {
      assert.equal(body.reasoning?.effort, model === "gpt-6.1-sol" ? "low" : undefined);
      assert.equal(body.text.format.strict, true);
      return Response.json({
        status: "completed",
        model: "test-model",
        service_tier: "fast",
        output: [text(JSON.stringify(search))],
      });
    }
    assert.equal(body.tools[0].type, "web_search");
    assert.equal(body.tool_choice, "required");
    assert.equal(JSON.parse(body.input).destination, "SFO");
    return Response.json({
      status: "completed",
      output: [
        { type: "web_search_call" },
        text("Published schedule.", [
          {
            type: "url_citation",
            url: "https://example.com/route",
            title: "Airline schedule",
          },
        ]),
      ],
    });
  });
  const result = await turn(newTraveler("live"), "Find me a flight", ai);
  assert.equal(calls, 2);
  assert.equal(result.source, "Live web research");
  assert.equal(result.sources.length, 1);
  assert.equal(result.trace.find(e => e.component === "Intent Router").output.serviceTier, "fast");
  assert.equal(result.offers.length, 0);
  assert(result.trace.at(-1).output.evidence.includes("Search flights"));
});
test("uncited model prose is discarded and an explicit verification link is available", async () => {
  const ai = openAI("test", async () =>
    Response.json({
      status: "completed",
      output: [
        { type: "web_search_call" },
        {
          type: "message",
          content: [
            { type: "output_text", text: "Seats are $10.", annotations: [] },
          ],
        },
      ],
    }),
  );
  const result = await ai.webFlights(search);
  assert.doesNotMatch(result.text, /\$10/);
  assert.equal(result.sources.length, 0);
});
test("a blocked restaurant request dispatches no model or flight tool", async () => {
  const r = await turn(newTraveler("live"), "Any restaurant recommendations?", {
    plan: assert.fail,
  });
  assert.deepEqual(
    r.trace.map((t) => t.component),
    ["Intent Router", "Lens"],
  );
});
test("no quota is reported accurately and a live request never returns sample offers", async () => {
  const ai = openAI("test", async () =>
    Response.json(
      {
        error: { code: "credit_balance_exhausted", type: "insufficient_quota" },
      },
      { status: 429 },
    ),
  );
  const t = newTraveler("live");
  await assert.rejects(turn(t, "Find flights", ai), /no available API credit/);
  assert.equal(t.chat.offers.length, 0);
});
test("offline rehearsal preserves query, requires review, and reuses one demo confirmation", async () => {
  const t = newTraveler("live");
  t.chat = newChat("demo");
  await turn(
    t,
    "Find flights from JFK to SFO next Friday for one adult",
    unavailable,
  );
  const direct = await turn(t, "Only show nonstop", unavailable);
  assert.equal(direct.offers.length, 2);
  assert.equal(t.chat.query.departure, "2026-12-04");
  await turn(t, "Include connections again", unavailable);
  await turn(t, "Confirm demo booking", unavailable);
  assert.equal(t.trips.length, 0);
  await turn(t, "Review AT 416", unavailable);
  assert.equal(t.chat.reviewed.total, "$248");
  await turn(t, "Confirm demo booking", unavailable);
  await turn(t, "Confirm demo booking", unavailable);
  assert.equal(t.trips.length, 1);
  await turn(t, "Remember my window seat for future trips", unavailable);
  t.chat = newChat("demo");
  const r = await turn(t, "What do you remember about me?", unavailable);
  assert.match(r.answer, /window/);
  assert.match(r.answer, /no active/);
  await turn(t, "Forget my seat preference", unavailable);
  assert.equal(t.seat, null);
});
test("Duffel request passes date, round trip, party and nonstop filters; results retain supplier data", async () => {
  const q = { ...search, returnDate: "2026-12-15", adults: 2, nonstop: true };
  const leg = (from, to, date) => ({
    segments: [
      {
        origin: { iata_code: from },
        destination: { iata_code: to },
        departing_at: date + "T08:00:00",
        arriving_at: date + "T11:00:00",
        marketing_carrier: { iata_code: "ZZ" },
        marketing_carrier_flight_number: "12",
      },
    ],
  });
  const offers = await duffelOffers(q, "test", async (url, o) => {
    assert.match(url, /return_offers=true/);
    assert.equal(o.headers["Duffel-Version"], "v2");
    const req = JSON.parse(o.body).data;
    assert.equal(req.passengers.length, 2);
    assert.equal(req.slices[1].departure_date, q.returnDate);
    assert.equal(req.max_connections, 0);
    return Response.json({
      data: {
        offers: [
          {
            id: "off_1",
            owner: { name: "Test airline" },
            total_currency: "USD",
            total_amount: "412.20",
            slices: [
              leg("JFK", "SFO", q.departure),
              leg("SFO", "JFK", q.returnDate),
            ],
          },
        ],
      },
    });
  });
  assert.equal(offers[0].price, 412.2);
  assert.deepEqual(
    offers[0].legs.map((l) => l.from),
    ["JFK", "SFO"],
  );
  const t = newTraveler("live");
  const result = await turn(
    t,
    "Search flights",
    { plan: async () => ({ model: "test", plan: search }) },
    { token: "duffel_test_example", supplier: async () => offers },
  );
  assert.equal(result.source, "Duffel test inventory");
  assert.equal(result.offers.length, 1);
  assert.equal(result.offers[0].airline, "Test airline");
});

test("a scope block skips the planner and assigns its estimated savings to routing only", async () => {
  const result = await turn(newTraveler(), "Recommend a restaurant", {
    plan: assert.fail,
  });
  const metric = result.trace.find(
    (e) => e.component === "Intent Router",
  ).tokenImpact;
  assert.equal(metric.skipped, true);
  assert.equal(metric.used, 0);
  assert.ok(metric.saved > 0);
  assert.equal(metric.saved, metric.estimatedInput + metric.estimatedOutput);
  assert.ok(result.trace.every((e) => e.component !== "Agent Playbooks"));
});

test("published answers keep measured routing usage separate from avoided generation", async () => {
  let calls = 0;
  const ai = openAI("test", async () => {
    calls++;
    return Response.json({
      status: "completed",
      model: "test-model",
      usage: { input_tokens: 110, output_tokens: 20, total_tokens: 130 },
      output: [
        {
          type: "message",
          content: [
            { type: "output_text", text: JSON.stringify({ route: "policy" }) },
          ],
        },
      ],
    });
  });
  const result = await turn(newTraveler(), "What can I bring on board?", ai);
  const routing = result.trace.find((e) => e.component === "Intent Router");
  const policy = result.trace.find((e) => e.component === "Agent Playbooks");
  assert.equal(calls, 1);
  assert.deepEqual(routing.tokenImpact, {
    saved: 0,
    skipped: false,
    used: 130,
  });
  assert.equal(policy.tokenImpact.used, 0);
  assert.ok(policy.tokenImpact.saved > 0);
  const { keysForTurn } = await import("../insight.js");
  const records = keysForTurn(result);
  assert.equal(
    records.find((r) => r.key === "iris:playbook:alt-bag-01").value.answer,
    result.answer,
  );
  assert.equal(
    records.find((r) => r.key.startsWith("iris:tokens:routing:")).value
      .stage_tokens_used,
    130,
  );
  assert.equal(
    records.find((r) => r.type === "STREAM").value.length,
    result.trace.length,
  );
});
