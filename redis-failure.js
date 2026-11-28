// Keep provider messages, endpoint names and credentials out of responses and logs.
const messages = {
  REDIS_CONFIG: "Set REDIS_URL in this Vercel environment and redeploy.",
  REDIS_URL:
    "The session database connection URL is invalid. Check the format of REDIS_URL in Vercel.",
  REDIS_AUTH: "The session database requires valid Redis credentials.",
  REDIS_ACL: "The Redis user lacks permission for this session operation.",
  REDIS_TLS: "The session database TLS connection could not be established.",
  REDIS_DNS: "The session database hostname could not be resolved.",
  REDIS_NETWORK: "The session database could not be reached.",
  REDIS_WRITE: "The session database is currently unable to accept writes.",
  REDIS_UNAVAILABLE: "The session database is unavailable.",
};

export class RedisSessionError extends Error {
  constructor(code) {
    super(messages[code]);
    this.code = code;
  }
}

export function classifyRedisFailure(error) {
  if (error instanceof RedisSessionError) return error;
  const { code = "", message = "" } = error || {};
  let category = "REDIS_UNAVAILABLE";
  if (
    code === "ERR_INVALID_URL" ||
    /not a valid Redis protocol|Invalid pathname|URI malformed/i.test(message)
  )
    category = "REDIS_URL";
  else if (
    /^(?:ERR )?(?:WRONGPASS|NOAUTH|AUTH failed|invalid username-password)/i.test(
      message,
    )
  )
    category = "REDIS_AUTH";
  else if (/\bNOPERM\b/.test(message)) category = "REDIS_ACL";
  else if (
    /CERT|SSL|TLS|SELF_SIGNED|UNABLE_TO_VERIFY/i.test(code) ||
    /certificate|tls alert|wrong version number/i.test(message)
  )
    category = "REDIS_TLS";
  else if (/^(ENOTFOUND|EAI_AGAIN)$/.test(code)) category = "REDIS_DNS";
  else if (
    /^(ECONNREFUSED|ECONNRESET|EHOSTUNREACH|ENETUNREACH|ETIMEDOUT|EPIPE)$/.test(
      code,
    ) ||
    /connection timeout|socket closed|client is offline|socket timeout/i.test(
      message,
    )
  )
    category = "REDIS_NETWORK";
  else if (/^(OOM|READONLY|MISCONF)\b/.test(message)) category = "REDIS_WRITE";
  return new RedisSessionError(category);
}
