import { createApi } from "../chat-api.js";
import { redisStore } from "../redis-store.js";

export default createApi({
  store: redisStore(
    process.env.REDIS_URL,
    process.env.VERCEL_ENV || "development",
  ),
  key: process.env.OPENAI_API_KEY,
  token: process.env.DUFFEL_ACCESS_TOKEN,
  hosted: true,
});
