import { ORPCError, onError, os } from "@orpc/server";

import { db } from "./lib/db";
import { logger } from "./lib/logger";
import { init } from "./lib/orpc";
import { rateLimit } from "./lib/orpc/rate-limit";
import { captureError } from "./telemetry/capture";

const dbProvider = os.middleware(async ({ next }) => {
  return next({
    context: {
      db,
    },
  });
});

export const base = init
  .use(rateLimit)
  .use(dbProvider)
  .use(
    onError((error, { path }) => {
      // Expected failures are declared by the routes.
      if (error instanceof ORPCError && error.status !== 500) return;
      logger.error(error, "Internal server error");
      captureError(error, path.join("."));
    }),
  )
  .errors({
    INTERNAL_SERVER_ERROR: {
      status: 500,
    },
    RATE_LIMIT_EXCEEDED: {
      status: 429,
      message: "Too many requests, please try again later.",
    },
  });
