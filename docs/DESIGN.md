# Altara Air · Airline booking with Redis Iris

**Product scope.** A direct-to-consumer web experience for shopping, buying, and viewing flights on a fictional airline. Guests can search and check out. Signed-in travelers can opt in to saving travel preferences. The trip assistant can compare offers, explain published policy, and look up authorized trip status. Launch with domestic, single-carrier itineraries in one market and currency.

**Key boundary.** Redis Iris supplies context for the assistant. The airline's Offer and Order Management system or passenger service system (PSS) supplies authoritative prices, availability, reservations, and ticket status. The payment service provider (PSP) handles payment. The airline application owns authorization, revalidation, and customer confirmation. The [IATA Offer and Order model](https://www.iata.org/en/programs/airline-distribution/retailing/ndc/) informs the adapter.

## Customer experience

| Moment | What the traveler sees | What the application does |
| --- | --- | --- |
| Search | A traveler types a route and dates, then sees comparable flight cards with local times, stops, cabin, and total price. The assistant can narrow the current search to nonstop or lowest price. | Validate origin, dates, party and market. Fetch shop offers from the airline service, then render typed results with server-issued offer references. Current instructions override saved defaults. |
| Compare | “What can I bring onboard?” yields the approved cabin baggage answer. A selected fare shows its specific allowance and conditions. | Route general questions to a published Playbooks FAQ. For a specific itinerary, obtain the rules by offer, operating carrier, fare brand and market. |
| Review | The traveler sees passengers, itinerary, fare terms and itemized total. If the fare changes, the new total is shown for approval. If it sells out, the UI offers a new search. | Reprice with the airline and issue a short-lived checkout revision tied to the actual offer and customer. Request a hold only when the supplier supports one. |
| Buy | A confirmation button opens or completes secure payment. The site can show “Processing,” “Reserved,” or “Ticketed,” according to the airline's actual state. | The booking service executes the permitted transaction and reconciles uncertain outcomes. The UI receives order status from the service. |
| Return | “You prefer an aisle seat” appears after opt-in. The customer can edit or forget it and can view a trip after account or guest ownership verification. | Recall allowed preferences by authenticated owner. Authorize each order lookup and query its current status. Preferences guide ranking or suggestions while availability and seat assignments come from the airline. |

The main booking flow is keyboard accessible within chat. Travelers can type follow-ups, review a fare card, and inspect the evidence for each turn. Its tools cannot issue tickets, charge a card, cancel a trip, or process a refund. The initial release hands off change and refund requests to the airline's servicing channels.

## Reference architecture

```mermaid
flowchart LR
    C["Traveler on web or mobile"] --> API["Airline application API"]
    API --> BOOK["Booking and account services"]
    API --> AG["Trip assistant orchestrator"]
    AG --> IR["Iris Intent Router"]
    AG --> PB["Iris Agent Playbooks"]
    AG --> AM["Iris Agent Memory"]
    AG --> GW["Iris Context Gateway"]
    GW --> MCP["Read-only airline MCP tools"]
    GW --> SURF["Context Surface over Redis Search"]
    MCP --> READ["Authorized airline read services"]
    BOOK --> AIR["Airline offer, order and ticketing systems"]
    READ --> AIR
    BOOK --> LEDGER["Durable checkout ledger"]
    BOOK --> PSP["Payment service provider"]
    DATA["Supported schedule and airport source DB"] --> RDI["Redis Data Integration"]
    RDI --> SURF
    AG -. "Optional sampled telemetry" .-> LENS["Iris Lens"]
```

### Iris capabilities

| Capability | Airline design |
| --- | --- |
| Intent Router | Classify messages into search, compare, general policy, offer-specific policy, trip lookup, preference management, or servicing handoff. Use a validated dispatch allowlist. Ask for clarification on weak or competing matches. Routing scores never grant authorization. [Intent Router docs](https://redis.io/docs/latest/develop/ai/context-engine/intent-router/) |
| Agent Playbooks | Airline content owners publish versioned FAQs for general topics and review procedures for agent handoffs. Separate policies by relevant locale and market. Only return a published answer applicable to the request. Recheck fare-specific exceptions through the airline. [Agent Playbooks docs](https://redis.io/docs/latest/develop/ai/context-engine/agent-playbooks/) |
| Agent Memory | Retain short-lived conversational context such as an airport or date once provided. Store an explicitly approved cross-session preference such as aisle or window as a scoped record. [Agent Memory docs](https://redis.io/docs/latest/develop/ai/context-engine/agent-memory/) |
| Context Gateway | Serve read-only MCP tools for `shop_flights`, `get_offer_rules`, and `lookup_trip`. Use a Context Surface over Redis for airport and schedule metadata. Turn off Gateway result caching for live fares, account data, and customer-scoped tool calls. [Context Gateway concepts](https://redis.io/docs/latest/develop/ai/context-engine/context-gateway/concepts/) |
| Lens and Agent Mesh | Evaluate Lens for sampled, redacted assistant diagnostics. Evaluate Agent Mesh if the app needs to resume assistant or disruption updates after a network interruption. Recover booking results from the durable ledger after reconnect. Both features were announced in beta. [November 2026 Redis Iris release](https://redis.io/press/redis-expands-redis-iris-to-give-ai-agents-the-memory-context-and-messaging-they-need-to-get-to-production/), [Lens docs](https://redis.io/docs/latest/develop/ai/context-engine/lens/), [Agent Mesh docs](https://redis.io/docs/latest/develop/ai/context-engine/agent-mesh/) |

### Context, freshness and isolation

- **Read models.** RDI snapshots and then replicates approved schedule, airport and route fields from a supported source database into Redis. Use stable record keys and keep source timestamps or versions. Publish airport code, city, time zone and route metadata through Redis Search and a Context Surface. Monitor replication lag, checkpoint health and rejected records. If freshness exceeds the agreed budget, bypass the projection or omit the affected data. During recovery, account for at-least-once replay and source-log retention. Validate removals after a resnapshot because a missed delete can leave stale records. [RDI architecture](https://redis.io/docs/latest/integrate/redis-data-integration/architecture/), [Context Surfaces docs](https://redis.io/docs/latest/develop/ai/context-engine/context-gateway/manage-context-surfaces/)
- **Live data.** Shop against the airline offer service. Capture supplier offer ID, expiry, source timestamp, currency, integer minor-unit total, fare rules and eligible party. Calculate time and currency formatting from structured data. If airline shopping is down, describe the outage and let travelers retry. Any cached schedule discovery remains informational. Always revalidate before creating the order.
- **Response reuse.** Serve applicable published FAQs directly with Playbooks. Consider LangCache if later releases generate repeatable answers from public content, scoped by locale and content version with a bounded TTL. Bypass semantic caching for quotes, availability, customer data and itinerary-specific rules. [LangCache docs](https://redis.io/docs/latest/develop/ai/context-engine/langcache/)
- **Gateway authorization.** Gateway access is granted for all tools it exposes and configured upstream credentials are distinct from the traveler's identity. Give each server workload a key for a dedicated read-only Gateway. For customer-scoped calls, have the application inject a short-lived, signed request context or a server-issued opaque capability outside the model-generated arguments. Bind it to subject, resource or action, audience and expiry. The upstream verifies it and enforces trip ownership on every request. An order number in a message establishes no access. Use account sign-in or a verified, limited guest session before showing a trip. [Context Gateway access and credentials](https://redis.io/docs/latest/develop/ai/context-engine/context-gateway/concepts/#access-and-credentials)
- **Memory lifecycle.** Store guests' temporary search context in the app session. For signed-in sessions, derive `ownerId` from the verified subject and bind each server-generated session ID to that owner. Send only allowlisted or redacted context to Iris. Keep checkout data in protected airline and PSP flows. For launch, deliberately write only approved structured preferences to long-term memory. Use namespaced owner-scoped reads and deterministic preference IDs. Verify extraction settings so general transcripts cannot automatically recreate a removed preference. A forget request blocks recall and writes first, then removes the record and any retained source events that could recreate it. Add a deletion check and keep reservation records governed by the separate booking policy. Suggested pilot limits are one day for chat context and 180 days for saved preferences, subject to the airline's privacy requirements. [Session ownership](https://redis.io/docs/latest/develop/ai/context-engine/agent-memory/sessions/), [Long-term memory](https://redis.io/docs/latest/develop/ai/context-engine/agent-memory/long-term-memory/), [Ingestion webhooks](https://redis.io/docs/latest/develop/ai/context-engine/agent-memory/ingestion-webhooks/)

The booking path uses deterministic code for prices, baggage applicability, deadlines, payment and status. The assistant renders totals and availability from authorized structured payloads and carries forward only their verified IDs. The application can render these responses directly if the model or Iris is unavailable. Deploy separate staging and production credentials and isolate public reference data, personalized memory, and booking records. Check region, network, service prerequisites, and the model provider's data handling before enabling a managed production memory service. [Iris deployment options](https://redis.io/docs/latest/operate/iris/), [Agent Memory prerequisites](https://redis.io/docs/latest/develop/ai/context-engine/agent-memory/quickstart/)

### Service contracts

| Application endpoint | Contract |
| --- | --- |
| `POST /offers/search` | Validated itinerary and party in. Normalized segments, price, currency, eligibility and opaque offer references out. |
| `POST /offers/{ref}/review` | Reprice the referenced offer and return the new checkout revision and terms, or return an unavailable status. |
| `POST /booking-attempts` | Accept the reviewed revision, payment-provider reference and idempotency key. Return the attempt ID and current status. |
| `GET /booking-attempts/{id}` | Verify ownership and return the durable status, latest customer-facing message, and an order reference when available. |
| `POST /assistant/turns` | Accept the chat session and current search reference. Return text and typed UI actions limited to read and navigation operations. |
| `PUT /preferences/seat` and `DELETE /preferences/seat` | Require an authenticated owner. Save an explicit value and consent event, or block further recall and delete it. |

### Booking and recovery

1. **Search and price.** An adapter translates the airline's shopping and pricing interfaces into versioned offer objects. Search results are indicative until revalidated. At selection, price for the actual itinerary, travelers and ancillaries. Show the returned total and expiry. A change or expiration produces a new review revision and requires explicit customer acceptance.
2. **Submit once.** Validate ownership, revision, expiry, accepted total and currency on the server. Open or resume a durable booking attempt under a unique customer-bound idempotency key and reject payload changes under that key. Record supplier and payment correlation IDs before reporting state to the client. A poll or refresh resumes the same attempt.
3. **Reconcile.** Run an adapter-specific state machine for order creation, payment authorization or capture, and ticket fulfillment. The supplier may combine stages or choose their order. Use provider idempotency where supported. When a timeout has an unknown result, reconcile by provider reference or status lookup before attempting any retry. Escalate unresolved cases instead of creating a second order or charge. Use verified, deduplicated payment and airline callbacks and a scheduled reconciliation job for stuck attempts.
4. **Show the actual state.** Use pending wording while a result is ambiguous. Distinguish a reservation from a ticket or confirmed fulfillment. If the charge succeeds but booking fails, resolve under supplier and PSP rules, including a void or refund when appropriate. Keep a durable audit record of accepted quote revisions, payment/order reference changes and customer-visible responses.

### Rollout and acceptance

| Release | Evidence to collect |
| --- | --- |
| 1. Read-only assistant | Deploy search, comparison and published policy behind a feature flag. On a labeled set check intent confusion, ambiguous questions, policy applicability and authorized sourcing of every price. Compare form completion with and without chat. |
| 2. Booking and opt-in memory | Replay revised prices, sold-out offers, double submits, payment or airline timeouts, cross-account lookups and consent revocation. Block rollout on evidence of a duplicate charge/order, cross-account data exposure, or an unauthorized write. Measure fare changes, booking completion and reconciliation age. |
| 3. Scale and servicing | Load test beyond the forecast peak, including cold cache and supplier brownouts. Track first usable results and assistant p95 by dependency, RDI lag, policy misses and booking state age. Set initial operating targets against the airline's measured supplier response times. Evaluate beta features independently of purchase reliability. |

## Local conversational application

Run the Node application from the `altara-air` directory with `npm start`. The server owns credentials, conversation state, private traveler preferences, and demo booking confirmations. See [local setup and flight sources](altara-air/README.md).

The chat sends free-form questions to the OpenAI Responses API. Live mode uses dated Duffel offers when configured, or current web research with citations. The Altara demo schedule supports repeatable repricing and confirmation. When model access fails in demo mode, the UI identifies the local rehearsal engine.

Maya’s guided story prefills editable questions and keeps its conversation separate from live flight search. **Inspect turn** opens the six-component Iris trace or a Redis Insight–style mock key browser. The routing and playbook events show estimated tokens saved for the operation they bypassed. On mobile, both views open in a dialog. **Preferences** includes the printable presenter script.
