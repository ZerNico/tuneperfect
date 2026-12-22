import { createClient } from "redis";

import { env } from "../config/env";
import { logger } from "./logger";

// Exported unconnected; the server entry point calls connectRedis() so that
// importing this module has no side effects.
export const redis = createClient({
  url: env.REDIS_URL,
  // While Redis is gone, fail right away (the rate limit then lets requests through) instead of
  // holding every request until the command times out.
  disableOfflineQueue: true,
  // The same when it's connected but doesn't answer. The timeout alone only covers sending the command.
  commandOptions: { timeout: 500, rejectInFlight: true },
}).on("error", (err) => logger.error(err, "Redis Client Error"));

export async function connectRedis() {
  if (!redis.isOpen) {
    await redis.connect();
  }
}
