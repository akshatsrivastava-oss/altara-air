import { returnStep } from "./story.js";
import { sampleOffers, duffelOffers, flightLink, money } from "./flights.js";
import { rehearse, compareSample } from "./rehearsal.js";
import { attachTokenImpact } from "./routing.js";

export const emptyTrip = () => ({ adults: 1, nonstop: false });
export const newChat = (mode = "live") => ({
  mode,
  id: crypto.randomUUID(),
  query: emptyTrip(),
  turns: [],
  offers: [],
  research: null,
  reviewed: null,
});
export const newTraveler = (mode = "demo") => ({
  seat: null,
  trips: [],
  chat: newChat(mode),
});
const carryOn =
  "On Altara demo flights, Economy includes one carry-on up to 22 × 14 × 9 inches, including wheels and handles, plus one personal item. Other airlines set their own allowances.";
const dining =
  /\b(restaurants?|bistros?|pizzerias?|steakhouses?)\b|where (?:can|should) (?:i|we) eat/i;
function dateOK(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false;
  const date = new Date(value + "T12:00:00Z");
  return Number.isFinite(+date) && date.toISOString().startsWith(value);
}
function updateQuery(q, p, today) {
  const next = { ...q };
  for (const field of [
    "origin",
    "destination",
    "departure",
    "returnDate",
    "adults",
    "nonstop",
    "maxPriceUSD",
    "seat",
  ]) {
    if (p[field] != null) next[field] = p[field];
  }
  if (p.oneWay) delete next.returnDate;
  if (p.clearBudget) delete next.maxPriceUSD;
  for (const k of ["origin", "destination"]) {
    if (next[k] && !/^[A-Z]{3}$/.test(next[k]))
      return {
        error:
          "Which three-letter airport code should I use for the " + k + "?",
      };
  }
  if (next.origin && next.origin === next.destination)
    return {
      error:
        "The two airports are the same. Which different destination should I search?",
    };
  if (!Number.isInteger(next.adults) || next.adults < 1 || next.adults > 9)
    return {
      error: "I can search for one to nine adults. How many are flying?",
    };
  if (
    next.maxPriceUSD != null &&
    (!Number.isFinite(next.maxPriceUSD) || next.maxPriceUSD < 0)
  )
    return { error: "What positive total budget in US dollars should I use?" };
  if (next.departure && (!dateOK(next.departure) || next.departure < today))
    return { error: "What upcoming departure date should I use?" };
  if (
    next.returnDate &&
    (!dateOK(next.returnDate) ||
      (next.departure && next.returnDate < next.departure))
  )
    return {
      error: "Which return date on or after your departure should I use?",
    };
  return { next };
}
export function offerSummary(o) {
  return {
    flight: o.legs.map((l) => l.flight).join(" / "),
    itinerary: o.legs,
    airline: o.airline,
    total: money(o.price, o.currency),
  };
}
export async function runTurn(
  traveler,
  message,
  { ai, token, today, requestId, supplier = duffelOffers },
) {
  const c = traveler.chat,
    start = performance.now(),
    trace = [];
  const event = (component, operation, input, output, status = "ok") =>
    trace.push({
      component,
      operation,
      input,
      output,
      status,
      elapsed: Math.round(performance.now() - start),
    });
  const output = {
    id: requestId,
    message,
    answer: "",
    offers: [],
    sources: [],
    trace,
    mode: c.mode,
  };
  const summaries = () => c.offers.map(offerSummary);
  const source =
    c.mode === "demo"
      ? "Altara demo schedule"
      : token
        ? token.startsWith("duffel_test_")
          ? "Duffel test inventory"
          : "Duffel airline offers"
        : "Live web research";
  const session = c.id.slice(0, 8);
  let pendingLookup;
  let routingUsage;
  let routingTier;
  let route,
    model = "none";
  const lens = (status) =>
    event(
      "Lens",
      "Inspect this turn",
      { session, turn: c.turns.length + 1 },
      {
        route: route || "unresolved",
        model,
        mode: c.mode,
        elapsedMs: Math.round(performance.now() - start),
        evidence: trace.map((e) => e.operation),
        outcome: status,
      },
      status === "failed" ? "error" : "ok",
    );
  try {
    let p = { route: "blocked" };
    if (!dining.test(message)) {
      const context = {
        today,
        sessionTrip: c.query,
        savedSeat: traveler.seat,
        source,
        offers: summaries(),
        reviewed: c.reviewed?.label || null,
        recent: c.turns
          .slice(-6)
          .map((t) => ({ user: t.message, agent: t.answer.slice(0, 480) })),
      };
      event(
        "Agent Memory",
        "Read session and traveler context",
        { session },
        {
          trip: c.query,
          previousTurns: context.recent.length,
          savedSeat: traveler.seat,
        },
      );
      if (ai) {
        try {
          const r = await ai.plan(message, context);
          p = r.plan;
          model = r.model;
          routingUsage = r.usage;
          routingTier = r.serviceTier;
        } catch (error) {
          if (c.mode !== "demo" || !/OpenAI|model returned/.test(error.message))
            throw error;
          event(
            "Lens",
            "Record model fallback",
            { requested: "OpenAI" },
            { reason: error.message, active: "Local rehearsal" },
          );
        }
      }
      if (model === "none") {
        if (c.mode !== "demo") throw new Error("Live search needs OpenAI.");
        p = rehearse(message, { today, offers: c.offers, query: c.query });
        model = "Local rehearsal";
      }
    }
    route = p.route;
    event(
      "Intent Router",
      route === "blocked"
        ? "Block an out-of-scope request"
        : "Dispatch " + route,
      { message },
      {
        route,
        decision: route === "blocked" ? "blocked" : "allowed",
        classifier: model === "none" ? "restaurant scope rule" : model,
        ...(routingTier && { serviceTier: routingTier }),
      },
      route === "blocked" ? "blocked" : "ok",
    );
    if (route === "blocked") {
      output.answer =
        "I can help with flights, fares, and Altara travel policies. Restaurant recommendations are outside my scope. Would you like to continue planning your flight?";
    } else if (route === "search") {
      const merged = updateQuery(c.query, p, today);
      if (merged.error) output.answer = merged.error;
      else {
        c.query = merged.next;
        c.offers = [];
        c.reviewed = null;
        c.research = null;
        const q = c.query;
        const missing = [
          ["origin", "departure airport"],
          ["destination", "destination airport"],
          ["departure", "departure date"],
        ]
          .filter(([k]) => !q[k])
          .map(([, name]) => name);
        event(
          "Agent Memory",
          "Update the current trip",
          { session },
          { trip: q, scope: "this conversation" },
        );
        if (missing.length)
          output.answer = "What " + missing.join(" and ") + " should I use?";
        else {
          pendingLookup = { capability: "shop_flights", source, query: q };
          if (c.mode === "demo" || token) {
            c.offers =
              c.mode === "demo" ? sampleOffers(q) : await supplier(q, token);
            output.offers = c.offers.map(offerSummary);
            const count = c.offers.length;
            output.answer = count
              ? "I found " +
                count +
                " " +
                (c.mode === "demo" ? "sample " : "") +
                "option" +
                (count === 1 ? "" : "s") +
                " from " +
                q.origin +
                " to " +
                q.destination +
                " for " +
                q.departure +
                ". These are totals for " +
                q.adults +
                (q.adults === 1 ? " adult." : " adults.") +
                " Which would you like to compare or review?"
              : c.mode === "demo"
                ? "No sample fares match. Try JFK to SFO, LAX or SEA in either direction, or relax a filter."
                : "The supplier returned no matching offers. Try changing your dates or filters.";
          } else {
            c.research = await ai.webFlights(q);
            output.answer = c.research.text;
            output.sources = c.research.sources;
          }
          output.source = source;
          output.link = c.mode === "live" ? flightLink(q) : null;
          event(
            "Context Gateway",
            "Search flights",
            { capability: "shop_flights", source, query: q },
            {
              offers: summaries(),
              sources: output.sources.map((s) => s.title),
              link: output.link,
            },
          );
          pendingLookup = null;
        }
      }
    } else if (route === "compare") {
      if (!c.offers.length && !c.research)
        output.answer = "Which route and departure date should I search first?";
      else {
        const evidence = {
          source,
          offers: summaries(),
          research: c.research,
          filters: c.query,
        };
        event(
          "Context Gateway",
          "Read the current search",
          { session },
          {
            source,
            offers: evidence.offers,
            sources: c.research?.sources || [],
          },
        );
        if (model === "Local rehearsal")
          output.answer = compareSample(c.offers);
        else output.answer = await ai.compare(message, evidence);
        output.sources = c.research?.sources || [];
        output.source = source;
      }
    } else if (route === "policy") {
      event(
        "Agent Playbooks",
        "Retrieve published carry-on policy",
        { topic: "carry-on", carrier: "Altara demo" },
        { article: "ALT-BAG-01", version: 1, answer: carryOn },
      );
      output.answer = carryOn;
    } else if (route === "save_seat" || route === "forget_seat") {
      if (
        route === "save_seat" &&
        !["window", "aisle", "middle"].includes(p.seat)
      )
        output.answer =
          "Which seat preference would you like me to remember for future trips?";
      else {
        traveler.seat = route === "forget_seat" ? null : p.seat;
        event(
          "Agent Memory",
          traveler.seat
            ? "Save a long-term preference"
            : "Forget the saved preference",
          { scope: "this traveler", request: message },
          { savedSeat: traveler.seat },
        );
        output.answer = traveler.seat
          ? "I’ll remember your " +
            traveler.seat +
            " seat preference for future visits on this browser."
          : "I’ve cleared your saved seat preference.";
      }
    } else if (route === "recall") {
      event(
        "Agent Memory",
        "Recall across visits",
        { session, lookup: "traveler profile and current session" },
        { savedSeat: traveler.seat, trip: c.query },
      );
      const q = c.query;
      output.answer =
        (traveler.seat
          ? "Your saved seat preference is " + traveler.seat + "."
          : "You haven’t saved a seat preference yet.") +
        " " +
        (q.origin || q.destination
          ? "In this chat we’re planning " +
            (q.origin || "an origin to be decided") +
            " to " +
            (q.destination || "a destination to be decided") +
            (q.departure ? " on " + q.departure : "") +
            (q.nonstop ? ", nonstop" : "") +
            (q.seat ? ", with your " + q.seat + " seat preference" : "") +
            "."
          : "This chat has no active flight search.");
    } else if (route === "review" || route === "book") {
      const i = Number.isInteger(p.choice) ? p.choice - 1 : null;
      const o =
        i == null
          ? c.offers.length === 1
            ? c.offers[0]
            : c.offers.find((o) => o.id === c.reviewed?.id)
          : c.offers[i];
      if (c.mode !== "demo") {
        output.answer =
          "For final fare rules, current availability and checkout, continue with the airline. I can help compare what we found.";
        if (c.query.origin && c.query.destination && c.query.departure)
          output.link = flightLink(c.query);
      } else if (
        route === "book" &&
        c.reviewed &&
        (i == null || o?.id === c.reviewed.id)
      ) {
        const r = c.reviewed;
        let trip = traveler.trips.find((t) => t.key === r.key);
        if (!trip) {
          trip = {
            key: r.key,
            confirmation: "AT-" + crypto.randomUUID().slice(0, 6).toUpperCase(),
            label: r.label,
            total: r.total,
            date: c.query.departure,
          };
          traveler.trips.unshift(trip);
        }
        event(
          "Agent Mesh",
          "Deliver booking status",
          { checkout: r.key, afterEvent: 0 },
          {
            events: [
              { seq: 1, state: "pending" },
              {
                seq: 2,
                state: "demo confirmed",
                confirmation: trip.confirmation,
              },
            ],
            consumer: "traveler chat",
          },
        );
        output.answer =
          "Your demo booking is confirmed for " +
          trip.label +
          " on " +
          trip.date +
          " at " +
          trip.total +
          ". Reference " +
          trip.confirmation +
          ". No payment was taken.";
      } else if (o && route === "review") {
        const label = o.legs.map((l) => l.flight).join(" / "),
          total = money(o.reviewPrice, o.currency);
        const key = c.reviewed?.id === o.id ? c.reviewed.key : crypto.randomUUID();
        c.reviewed = { id: o.id, label, total, key };
        event(
          "Context Gateway",
          "Review the sample fare",
          { offer: o.id },
          {
            quoted: money(o.price),
            current: total,
            rules: "Economy • standard seat selection at check-in",
          },
        );
        output.answer =
          label +
          " is " +
          total +
          " total for your party" +
          (o.price !== o.reviewPrice
            ? " after repricing from " + money(o.price)
            : "") +
          ". Standard seat selection opens at check-in. To accept this total, type “Confirm the demo booking.”";
        output.offerToBook = true;
      } else
        output.answer = c.offers.length
          ? "Which option should I review? Give me its flight number or position before confirming the demo booking."
          : "Search for a flight first so I can show the options.";
    } else if (route === "trips") {
      event(
        "Context Gateway",
        "Look up this traveler’s demo trips",
        { scope: "current traveler" },
        {
          trips: traveler.trips.map((t) => ({
            confirmation: t.confirmation,
            date: t.date,
          })),
        },
      );
      output.answer = traveler.trips.length
        ? traveler.trips
            .map(
              (t) =>
                t.label +
                " · " +
                t.date +
                " · " +
                t.total +
                " · " +
                t.confirmation,
            )
            .join("\n")
        : "You haven’t booked any demo trips on this browser yet.";
    } else output.answer = p.reply || "Where would you like to fly?";
    output.engine = model;
    lens("completed");
    return attachTokenImpact(output, routingUsage);
  } catch (error) {
    if (pendingLookup)
      event(
        "Context Gateway",
        "Flight lookup failed",
        pendingLookup,
        { source, completed: false },
        "error",
      );
    lens("failed");
    error.trace = trace;
    throw error;
  }
}

export function conversationState(t) {
  return {
    chat: t.chat.id,
    mode: t.chat.mode,
    seat: t.seat,
    turns: [...(t.chat.previousVisit || []), ...t.chat.turns].map((turn) =>
      attachTokenImpact(turn),
    ),
    storyStep: t.chat.storyStep ?? 0,
  };
}

export async function appendTurn(t, message, step, options) {
  if (step === returnStep) {
    const previous = t.chat;
    t.chat = newChat("demo");
    t.chat.previousChatId = previous.id;
    t.chat.previousVisit = [
      ...(previous.previousVisit || []),
      ...previous.turns,
    ].slice(-45);
  }
  const output = await runTurn(t, message, options);
  if (step != null) {
    output.storyStep = step;
    t.chat.storyStep = step + 1;
  }
  t.chat.turns.push(output);
  t.chat.turns = t.chat.turns.slice(-45);
}
