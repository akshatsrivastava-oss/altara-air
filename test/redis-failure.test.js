import test from "node:test";
import assert from "node:assert/strict";
import { redisStore } from "../redis-store.js";
import { classifyRedisFailure } from "../redis-failure.js";

test("Redis diagnostics preserve the category and discard provider details", () => {
  for (const [message, code, expected] of [
    ["WRONGPASS invalid username-password pair", "", "REDIS_AUTH"],
    ["NOAUTH Authentication required.", "", "REDIS_AUTH"],
    ["NOPERM access to a key denied", "", "REDIS_ACL"],
    ["certificate verify failed", "SELF_SIGNED_CERT_IN_CHAIN", "REDIS_TLS"],
    ["getaddrinfo", "ENOTFOUND", "REDIS_DNS"],
    ["connect", "ECONNREFUSED", "REDIS_NETWORK"],
    ["READONLY cannot write", "", "REDIS_WRITE"],
    ["unexpected error", "", "REDIS_UNAVAILABLE"],
  ]) {
    const failure = classifyRedisFailure({
      message: message + " sentinel-private-value",
      code,
    });
    assert.equal(failure.code, expected);
    assert.doesNotMatch(failure.message, /sentinel-private-value/);
  }
});
test("missing and malformed Redis URLs yield distinct safe configuration errors", async () => {
  for (const [url, code] of [
    ["  ", "REDIS_CONFIG"],
    ["https://private-value.example", "REDIS_URL"],
  ]) {
    await assert.rejects(
      redisStore(url, "test").read("test"),
      (e) => e.code === code && !e.message.includes("private-value"),
    );
  }
});
