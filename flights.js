const sampleRoutes = { SFO: [268, 375], LAX: [251, 360], SEA: [244, 355] };
const schedule = [
  { flight: 238, west: 505, east: 525, delay: 0, price: 0, stops: 0 },
  { flight: 416, west: 665, east: 605, delay: 107, price: -50, stops: 1 },
  { flight: 552, west: 835, east: 740, delay: -7, price: 30, stops: 0 },
];
function clock(minutes) {
  const m = ((minutes % 1440) + 1440) % 1440;
  return (
    String(Math.floor(m / 60)).padStart(2, "0") +
    ":" +
    String(m % 60).padStart(2, "0")
  );
}
export const money = (amount, currency = "USD") =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  })
    .format(amount)
    .replace(/\.00$/, "");
export function flightLink(q) {
  const search = [
    q.nonstop && "nonstop",
    "flights from",
    q.origin,
    "to",
    q.destination,
    "on",
    q.departure,
    q.returnDate && "returning " + q.returnDate,
    "for",
    q.adults,
    "adult(s)",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    "https://www.google.com/travel/flights?q=" + encodeURIComponent(search)
  );
}
export function sampleOffers(q) {
  const east = q.destination === "JFK";
  const route = sampleRoutes[east ? q.origin : q.destination];
  if (!route || (!east && q.origin !== "JFK")) return [];
  function leg(s, eastbound, date, from, to) {
    const depart = eastbound ? s.east : s.west;
    const duration = route[1] + s.delay - (eastbound ? 45 : 0);
    return {
      from,
      to,
      date,
      depart: clock(depart),
      arrive: clock(depart + duration + (eastbound ? 180 : -180)),
      stops: s.stops,
      flight: "AT " + (s.flight + Number(eastbound)),
    };
  }
  return schedule
    .map((s) => {
      const legs = [leg(s, east, q.departure, q.origin, q.destination)];
      if (q.returnDate)
        legs.push(leg(s, !east, q.returnDate, q.destination, q.origin));
      const price = (route[0] + s.price) * q.adults * legs.length;
      return {
        id: "AT-" + s.flight,
        airline: "Altara Air",
        price,
        reviewPrice:
          price + (s.flight === 416 ? 30 * q.adults * legs.length : 0),
        currency: "USD",
        legs,
      };
    })
    .filter(
      (o) =>
        (!q.nonstop || o.legs.every((l) => !l.stops)) &&
        (q.maxPriceUSD == null || o.price <= q.maxPriceUSD),
    );
}
export async function duffelOffers(q, token, transport = fetch) {
  const slices = [
    {
      origin: q.origin,
      destination: q.destination,
      departure_date: q.departure,
    },
  ];
  if (q.returnDate)
    slices.push({
      origin: q.destination,
      destination: q.origin,
      departure_date: q.returnDate,
    });
  let r;
  try {
    r = await transport(
      "https://api.duffel.com/air/offer_requests?return_offers=true&supplier_timeout=18000",
      {
        method: "POST",
        signal: AbortSignal.timeout(28000),
        headers: {
          "Duffel-Version": "v2",
          Authorization: "Bearer " + token,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          data: {
            slices,
            cabin_class: "economy",
            passengers: Array.from({ length: q.adults }, () => ({
              type: "adult",
            })),
            ...(q.nonstop ? { max_connections: 0 } : {}),
          },
        }),
      },
    );
  } catch {
    throw new Error("The flight supplier timed out. Please retry your search.");
  }
  if (!r.ok)
    throw new Error(
      "The flight supplier could not complete this search (HTTP " +
        r.status +
        "). Please retry or change the route.",
    );
  const payload = await r.json();
  if (!Array.isArray(payload.data?.offers))
    throw new Error(
      "The flight supplier returned an unreadable response. Please retry.",
    );
  return payload.data.offers
    .filter((o) => !o.expires_at || Date.parse(o.expires_at) > Date.now())
    .map((o) => ({
      id: o.id,
      airline: o.owner.name,
      currency: o.total_currency,
      price: Number(o.total_amount),
      expires: o.expires_at,
      legs: o.slices.map((slice) => {
        const first = slice.segments[0],
          last = slice.segments.at(-1);
        return {
          from: first.origin.iata_code,
          to: last.destination.iata_code,
          date: first.departing_at.slice(0, 10),
          depart: first.departing_at.slice(11, 16),
          arrive: last.arriving_at.slice(11, 16),
          arrivalDate: last.arriving_at.slice(0, 10),
          stops: slice.segments.length - 1,
          flight: slice.segments
            .map(
              (s) =>
                s.marketing_carrier.iata_code +
                " " +
                s.marketing_carrier_flight_number,
            )
            .join(" / "),
        };
      }),
    }))
    .filter(
      (o) =>
        (q.maxPriceUSD == null ||
          (o.currency === "USD" && o.price <= q.maxPriceUSD)) &&
        (!q.nonstop || o.legs.every((l) => l.stops === 0)),
    )
    .sort((a, b) => a.currency.localeCompare(b.currency) || a.price - b.price)
    .slice(0, 6);
}
