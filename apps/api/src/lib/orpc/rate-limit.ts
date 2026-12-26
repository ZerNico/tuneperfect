import { init } from ".";
import { env } from "../../config/env";
import { tryCatch } from "../../utils/try-catch";
import { logger } from "../logger";
import { redis } from "../redis";

export interface RateLimitMetadata {
  rateLimit: {
    windowMs: number;
    limit: number;
  };
}

const REDIS_SCRIPT = `
local key = KEYS[1]
local limit = tonumber(ARGV[1])
local windowMs = tonumber(ARGV[2])

local current = redis.call("INCR", key)

if current == 1 then
  redis.call("PEXPIRE", key, windowMs)
end

return { current, redis.call("PTTL", key) }
`;

let scriptHash: string | null = null;

async function loadScript(): Promise<string | null> {
  if (scriptHash) {
    return scriptHash;
  }

  const [error, sha] = await tryCatch(redis.scriptLoad(REDIS_SCRIPT) as Promise<string>);

  if (error) {
    logger.error(error, "Failed to load rate limit Redis script");
    return null;
  }

  scriptHash = sha;
  logger.info("Rate limit Redis script loaded successfully");
  return scriptHash;
}

type RateLimitResult = [number, number];

async function executeRateLimit(key: string, limit: number, windowMs: number): Promise<RateLimitResult> {
  const sha = await loadScript();

  // Try EVALSHA first if we have the script hash
  if (sha) {
    const [error, result] = await tryCatch<RateLimitResult, Error>(
      redis.evalSha(sha, {
        keys: [key],
        arguments: [limit.toString(), windowMs.toString()],
      }) as Promise<RateLimitResult>,
    );

    if (!error) {
      return result;
    }

    if (error.message.includes("NOSCRIPT")) {
      // Script was evicted, reset hash
      scriptHash = null;
    } else {
      throw error;
    }
  }

  // Fallback to EVAL
  const [error, result] = await tryCatch<RateLimitResult, Error>(
    redis.eval(REDIS_SCRIPT, {
      keys: [key],
      arguments: [limit.toString(), windowMs.toString()],
    }) as Promise<RateLimitResult>,
  );

  if (error) {
    throw error;
  }

  return result;
}

function applyRateLimitHeaders(
  context: { resHeaders?: Headers },
  limit: number,
  remaining: number,
  reset: number,
  windowMs: number,
) {
  context.resHeaders?.set("RateLimit-Limit", limit.toString());
  context.resHeaders?.set("RateLimit-Remaining", remaining.toString());
  context.resHeaders?.set("RateLimit-Reset", reset.toString()); // Seconds until window reset
  context.resHeaders?.set("RateLimit-Policy", `${limit};w=${Math.ceil(windowMs / 1000)}`); // Policy with window size in seconds
}

export function getClientIp(headers?: Headers): string {
  // Only trust forwarding headers when running behind a trusted reverse proxy.
  // Otherwise a client could spoof them to bypass rate limiting.
  if (!env.TRUSTED_PROXY_ENABLED) {
    return "unknown";
  }

  // x-forwarded-for may be a list ("client, proxy1, proxy2"). The right-most
  // entry is the one appended by our trusted reverse proxy and therefore the
  // only one that cannot be spoofed by the client. Using the left-most entry
  // would let attackers get a fresh rate-limit bucket per request by sending
  // arbitrary X-Forwarded-For headers.
  const forwardedFor = headers?.get("x-forwarded-for");
  if (forwardedFor) {
    const clientIp = forwardedFor.split(",").at(-1)?.trim();
    if (clientIp) {
      return clientIp;
    }
  }

  return headers?.get("x-real-ip") ?? "unknown";
}

/** One key per connection: a home gets a whole IPv6 /64, so its devices could otherwise change address for every request. */
export function rateLimitSubject(ip: string): string {
  if (!ip.includes(":")) return ip;
  const address = URL.parse(`http://[${ip.replace(/%.*$/, "")}]/`)?.hostname.slice(1, -1);
  if (!address) return ip;
  const mapped = /^::ffff:([\da-f]+):([\da-f]+)$/.exec(address);
  if (mapped) {
    const [high, low] = [Number.parseInt(mapped[1]!, 16), Number.parseInt(mapped[2]!, 16)];
    return [high >> 8, high & 255, low >> 8, low & 255].join(".");
  }
  const [start = "", end] = address.split("::");
  const groups = start ? start.split(":") : [];
  if (end !== undefined) {
    const rest = end ? end.split(":") : [];
    groups.push(...Array.from({ length: 8 - groups.length - rest.length }, () => "0"), ...rest);
  }
  return `${groups.slice(0, 4).join(":")}::/64`;
}

/** Counts one more and says whether that's still within the limit. Unlike `rateLimit`, it's a no without Redis. */
export async function withinLimit(key: string, limit: number, windowMs: number): Promise<boolean> {
  const [error, result] = await tryCatch(executeRateLimit(`limit:${key}`, limit, windowMs));
  if (error) {
    logger.warn(error, "Limit check failed, refusing");
    return false;
  }
  return result[0] <= limit;
}

export const rateLimit = init.middleware(async ({ procedure, next, path, errors, context }) => {
  const rateLimitMeta = procedure["~orpc"].meta.rateLimit;
  const windowMs = rateLimitMeta?.windowMs;
  const limit = rateLimitMeta?.limit;

  const ip = rateLimitSubject(getClientIp(context.headers));
  const key = `rate-limit:${path.join(":")}:${ip}`;

  const [error, result] = await tryCatch(executeRateLimit(key, limit, windowMs));

  // Without Redis nothing is counted: let requests through rather than fail every endpoint
  if (error) {
    logger.error(error, "Rate limit check failed, allowing request");
    return next();
  }

  const [current, ttl] = result;

  const remaining = Math.max(0, limit - current);
  const reset = Math.ceil(ttl / 1000);
  const retryAfter = reset;

  applyRateLimitHeaders(context, limit, remaining, reset, windowMs);

  if (current > limit) {
    context.resHeaders?.set("Retry-After", retryAfter.toString());
    throw errors.RATE_LIMIT({
      message: "Rate limit exceeded",
      data: {
        retryAfter,
      },
    });
  }

  return next();
});
