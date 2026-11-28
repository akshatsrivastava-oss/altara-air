// Limited offline parser for the named demo itinerary. Live research always requires OpenAI.
const airports = {
  "san francisco": "SFO",
  "new york": "JFK",
  "los angeles": "LAX",
  seattle: "SEA",
};
const days = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
];
function relativeDay(today, n) {
  const d = new Date(today + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function rehearse(message, { today, offers, query }) {
  let t = message.toLowerCase();
  const p = {
    route: "help",
    reply:
      "In local rehearsal I can search JFK and the West Coast airports, compare demo fares, review an option, explain carry-ons, or remember your seat. What would you like to try?",
  };
  const seat = t.match(/\b(window|aisle|middle)\b/)?.[1];
  if (/forget|clear.*preference/.test(t)) return { ...p, route: "forget_seat" };
  if (seat && /remember|save|future|next time/.test(t))
    return { ...p, route: "save_seat", seat };
  if (
    /recall|what.*(remember|preference|seat do i|current trip)|what.*plan(ned|ning)|which seat do i/.test(
      t,
    )
  )
    return { ...p, route: "recall" };
  if (/my trips|reservations|booked trips|my booking/.test(t))
    return { ...p, route: "trips" };
  if (/carry.on|baggage|bring onboard/.test(t))
    return { ...p, route: "policy" };
  if (/confirm|\bbuy\b|^book\b/.test(t)) return { ...p, route: "book" };
  const num = t.match(/(?:option|flight)\s*#?\s*([1-6])\b/);
  const flight = t.match(/\bat\s*(\d{3})\b/);
  if (num) p.choice = Number(num[1]);
  if (flight)
    p.choice =
      offers.findIndex((o) =>
        o.legs.some((l) => l.flight === "AT " + flight[1]),
      ) + 1;
  if (t.includes("cheapest") && offers.length)
    p.choice =
      offers.indexOf(offers.reduce((a, b) => (a.price <= b.price ? a : b))) + 1;
  if (/review|select|fare rules/.test(t)) return { ...p, route: "review" };
  if (
    /compare|trade.?off|difference|why.*(cheap|expensive)|which.*cheaper/.test(
      t,
    )
  )
    return { ...p, route: "compare" };
  for (const [name, code] of Object.entries(airports))
    t = t.replaceAll(name, code.toLowerCase());
  const codes = [...t.matchAll(/\b(jfk|sfo|lax|sea)\b/g)].map((m) =>
    m[1].toUpperCase(),
  );
  if (codes.length >= 2) [p.origin, p.destination] = codes;
  else if (codes.length === 1) {
    if (t.includes("from ") || (!query.origin && query.destination))
      p.origin = codes[0];
    else p.destination = codes[0];
  }
  const dates = t.match(/\b\d{4}-\d{2}-\d{2}\b/g) || [];
  if (dates[0]) {
    if (/return(?:ing)? on/.test(t) && dates.length === 1)
      p.returnDate = dates[0];
    else p.departure = dates[0];
  }
  if (dates[1]) p.returnDate = dates[1];
  if (t.includes("tomorrow")) p.departure = relativeDay(today, 1);
  if (/\btoday\b/.test(t)) p.departure = today;
  const weekday = days.findIndex((d) => t.includes(d));
  if (weekday >= 0)
    p.departure = relativeDay(
      today,
      (weekday - new Date(today + "T12:00:00Z").getUTCDay() + 7) % 7 || 7,
    );
  if (/non.?stop|direct flights?/.test(t))
    p.nonstop = !/include stops|allow stops|any stops/.test(t);
  if (
    /allow (?:a )?(?:stop|connection)|include (?:all|connections|stops)|show all/.test(
      t,
    )
  )
    p.nonstop = false;
  const adults = t.match(/\b([1-9]|one|two|three|four) adults?/);
  if (adults)
    p.adults =
      Number(adults[1]) || { one: 1, two: 2, three: 3, four: 4 }[adults[1]];
  const budget = t.match(/(?:under|budget(?: of)?|less than)\s*\$?([\d.]+)/);
  if (budget) p.maxPriceUSD = Number(budget[1]);
  if (/no budget|remove.*budget/.test(t)) p.clearBudget = true;
  if (seat) p.seat = seat;
  if (/one.way/.test(t)) p.oneWay = true;
  if (
    Object.keys(p).length > 2 ||
    /find flights|search flights|fly from/.test(t)
  )
    p.route = "search";
  else if (!/flight|hello|hi\b|help|travel|fare|altara/.test(t))
    p.route = "blocked";
  return p;
}
export function compareSample(offers) {
  if (!offers.length) return "Search for a demo flight first.";
  const cheapest = offers.reduce((a, b) => (a.price <= b.price ? a : b));
  const direct = offers.find((o) => o.legs.every((l) => l.stops === 0));
  const label = (o) =>
    o.legs[0].flight +
    " at " +
    new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: o.currency,
      maximumFractionDigits: 0,
    }).format(o.price);
  return (
    (cheapest.legs[0].stops
      ? "The lowest fare is "
      : "The lowest nonstop fare is ") +
    label(cheapest) +
    (cheapest.legs[0].stops ? " with one stop." : ".") +
    (direct && direct !== cheapest
      ? " For a nonstop option, consider " + label(direct) + "."
      : "")
  );
}
