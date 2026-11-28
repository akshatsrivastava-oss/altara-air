import { createClient } from "@redis/client";
import { createHash } from "node:crypto";

const yearInSeconds = 365 * 24 * 60 * 60;
// A terminated function releases its lease after the 240-second execution limit.
const leaseSeconds = 250;
const saveIfOwned = `
  if redis.call("GET", KEYS[1]) ~= ARGV[1] then return 0 end
  redis.call("SET", KEYS[2], ARGV[2], "EX", ARGV[3])
  return 1`;
const releaseIfOwned = `
  if redis.call("GET", KEYS[1]) == ARGV[1] then return redis.call("DEL", KEYS[1]) end
  return 0`;
const countRequest = `
  local count = redis.call("INCR", KEYS[1])
  if count == 1 then redis.call("EXPIRE", KEYS[1], 60) end
  return count`;

export function redisStore(url, environment) {
  const prefix = "altara:" + environment + ":";
  const traveler = (id) => prefix + "traveler:{" + id + "}";
  let client, connecting;
  async function connection() {
    if (!url) {
      const error = new Error("Redis connection URL is missing");
      error.code = "ALTARA_REDIS_CONFIG";
      throw error;
    }
    if (!client) {
      client = createClient({
        url,
        socket: { connectTimeout: 5000, reconnectStrategy: false },
        commandOptions: { timeout: 5000 },
        disableOfflineQueue: true,
      });
      client.on("error", () =>
        console.warn("Altara Redis connection interrupted."),
      );
    }
    if (!client.isReady) {
      connecting ??= client.connect().finally(() => {
        connecting = undefined;
      });
      await connecting;
    }
    return client;
  }
  return {
    async read(id) {
      return (await connection()).get(traveler(id));
    },
    async create(id, data) {
      const db = await connection();
      const ok = await db.set(traveler(id), data, {
        NX: true,
        EX: yearInSeconds,
      });
      if (!ok) throw new Error("Could not initialize traveler");
    },
    async lock(id, lease) {
      return (await connection()).set(traveler(id) + ":lock", lease, {
        NX: true,
        EX: leaseSeconds,
      });
    },
    async save(id, lease, data) {
      const key = traveler(id);
      return (await connection()).eval(saveIfOwned, {
        keys: [key + ":lock", key],
        arguments: [lease, data, String(yearInSeconds)],
      });
    },
    async unlock(id, lease) {
      return (await connection()).eval(releaseIfOwned, {
        keys: [traveler(id) + ":lock"],
        arguments: [lease],
      });
    },
    async allowRequest(address) {
      const key =
        prefix + "rate:" + createHash("sha256").update(address).digest("hex");
      const db = await connection();
      const count = await db.eval(countRequest, { keys: [key], arguments: [] });
      return count <= 24;
    },
  };
}
