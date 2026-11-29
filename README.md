# Altara Air

A mobile-first flight concierge with an OpenAI Responses API backend and a per-turn Redis Iris teaching panel. Requires Node.js 22.13 or later. Local runs use SQLite. Vercel deployments share traveler state through Redis Cloud.

## Publish on Vercel

1. In [Vercel New Project](https://vercel.com/new), connect GitHub, grant access to the private `altara-air` repository, and import it. Use the repository root, the **Other** framework preset, and the build settings from `vercel.json`. Deploy to create the project.
2. In the Vercel **Storage** tab, create or select a Redis Cloud database. Choose **Connect Project**, select Altara Air and **Production**, and confirm. Under **Settings → Environment Variables**, verify the app has a server-side `REDIS_URL` containing the database connection URL. If you selected a custom integration prefix, set `REDIS_URL` to that connection URL. [Redis Cloud setup](https://redis.io/docs/latest/operate/rc/cloud-integrations/vercel/)
3. For live flight searches, add a fresh `OPENAI_API_KEY` in the Production environment. Maya’s guided story can run with the local rehearsal engine and sample fares without this key. `DUFFEL_ACCESS_TOKEN` is optional.
4. In **Deployments**, redeploy the latest production commit after connecting storage or changing environment variables. Open the **production domain** on your phone and append `/?mode=demo` to start Maya’s story. Try a search, reload, and open **Preferences → Presenter resources** to check the session and the narration links.

To exercise a pull request on Vercel, also connect a database to the **Preview** environment and redeploy the preview. Production and preview records use different Redis key prefixes. The session cookie identifies each browser. A fresh phone browser starts its own traveler history.

## Run locally

From this directory, run `npm ci`, set `OPENAI_API_KEY` for live searches, and run `npm start`. Open [Altara Air](http://127.0.0.1:3417/) or the [demo itinerary](http://127.0.0.1:3417/?mode=demo). Run `npm test` for the provider contracts and conversation regression checks. To include the multi-instance hosting test, set `ALTARA_TEST_REDIS_URL` to a disposable Redis database before running the tests. New travelers start in Maya’s demo story. Select Live flight search for free-form flight research. Each mode keeps its own conversation.

| Setting | Purpose |
| --- | --- |
| `OPENAI_API_KEY` | Server-side project key with API credit. The local workspace also supports an owner-readable key file outside the app directory. The environment takes precedence. |
| `OPENAI_MODEL` | Defaults to `gpt-6.1-sol` with Fast processing. Routing uses low reasoning effort to reduce wait time. A different model uses its own default tier and reasoning settings and must support structured output and web search. |
| `DUFFEL_ACCESS_TOKEN` | Optional. Use supplier offers for live searches. Duffel test inventory is labeled separately. |
| `ALTARA_DATA_DIR` | Directory for the persistent SQLite traveler store. Defaults to the ignored `.local/` directory. |
| `HOST`, `PORT` | Default to loopback on port 3417. |
| `ALTARA_HTTPS` | Set to `1` if an HTTPS reverse proxy terminates TLS for the server. |

## Flight sources

**Live search** uses OpenAI to interpret new questions and follow-ups. With a Duffel token, the flight tool requests dated offers for the party. Without a token, OpenAI web search researches the route and returns source links. Public schedules and references may lack exact-date fares or seat availability. Airline checkout handles live purchases.

**Altara demo schedule** uses sample fares between JFK and SFO, LAX, or SEA in either direction. The model interprets the conversation when available. If OpenAI is unavailable, each affected turn identifies its local rehearsal engine. A reviewed sample itinerary can generate a demo confirmation. No money changes hands.

**Presenter story** prefills editable questions in chat and advances after a successful reply. Open **Preferences → Presenter resources** for the 2:25 video, its timestamped narration and the presenter guide. In a fresh chat, ask what the concierge remembers to distinguish session constraints from a saved seat preference. The same browser cookie identifies the local traveler. The Iris component views illustrate the six products using recorded application operations and timing.

[Watch Maya’s demo](https://drive.google.com/file/d/1VtTqPVlwYlfiuQ1x-UyM6pawMkOrXA76/view?usp=sharing) · [Video file](docs/Altara-Air-Mayas-Demo-Story.mp4) · [Narration PDF](assets/mayas-demo-narration.pdf) · [Presenter guide](assets/altara-air-demo-script.pdf) · [Application design](docs/DESIGN.md)

**Inspect turn** offers Iris activity and a Redis Insight–style mock key browser. Each historical snapshot projects its own trace into hashes, JSON documents and streams. Estimated LLM tokens saved are scoped to the skipped call. The restaurant rule bypasses classification, and the carry-on playbook bypasses answer generation. The estimate adds the UTF-8 lengths of the example input and output, each rounded up at four bytes per token. Routing usage comes from OpenAI when available. Older turns may lack measured usage.

The hosted API keeps traveler records, turn locks and rate limits in Redis. The static build includes the browser interface and presenter PDFs. Both environments illustrate Iris activity using the app’s recorded operations.

If Redis is unavailable when Maya’s story opens, the demo runs the sample itinerary in the browser and labels the rehearsal. Its bookings and preferences stay in that tab’s session storage. **Reconnect** returns to the hosted session when Redis is available. Live flight search always requires the hosted API.

[Redis Iris](https://redis.io/docs/latest/develop/ai/context-engine/) · [OpenAI Responses](https://developers.openai.com/api/docs/guides/structured-outputs?api-mode=responses) · [OpenAI web search](https://developers.openai.com/api/docs/guides/tools-web-search) · [Duffel offer requests](https://duffel.com/docs/api/v2/offer-requests/create-offer-request)

