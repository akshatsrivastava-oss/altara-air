import { createClient } from "@redis/client";
import { RedisSessionError, classifyRedisFailure } from "./redis-failure.js";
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
    if (!url?.trim()) throw new RedisSessionError("REDIS_CONFIG");
    if (!client) {
      client = createClient({
        url: url.trim(),
        socket: { connectTimeout: 5000, reconnectStrategy: false },
        commandOptions: { timeout: 5000 },
        disableOfflineQueue: true,
      });
      client.on("error", (error) =>
        console.warn(
          "Altara Redis connection:",
          classifyRedisFailure(error).code,
        ),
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
  async function command(run) {
    try {
      return await run(await connection());
    } catch (error) {
      throw classifyRedisFailure(error);
    }
  }
  return {
    async read(id) {
      return command((db) => db.get(traveler(id)));
    },
    async create(id, data) {
      const ok = await command((db) =>
        db.set(traveler(id), data, { NX: true, EX: yearInSeconds }),
      );
      if (!ok) throw new Error("Could not initialize traveler");
    },
    async lock(id, lease) {
      return command((db) =>
        db.set(traveler(id) + ":lock", lease, { NX: true, EX: leaseSeconds }),
      );
    },
    async save(id, lease, data) {
      const key = traveler(id);
      return command((db) =>
        db.eval(saveIfOwned, {
          keys: [key + ":lock", key],
          arguments: [lease, data, String(yearInSeconds)],
        }),
      );
    },
    async unlock(id, lease) {
      return command((db) =>
        db.eval(releaseIfOwned, {
          keys: [traveler(id) + ":lock"],
          arguments: [lease],
        }),
      );
    },
    async allowRequest(address) {
      const key =
        prefix + "rate:" + createHash("sha256").update(address).digest("hex");
      const count = await command((db) =>
        db.eval(countRequest, { keys: [key], arguments: [] }),
      );
      return count <= 24;
    },
  };
}
