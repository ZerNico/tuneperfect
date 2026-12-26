import { OpenAPIHandler } from "@orpc/openapi/fetch";
import { OpenAPIReferencePlugin } from "@orpc/openapi/plugins";
import type { RouterClient } from "@orpc/server";
import { RPCHandler } from "@orpc/server/fetch";
import { CORSPlugin, ResponseHeadersPlugin, StrictGetMethodPlugin } from "@orpc/server/plugins";
import { experimental_ValibotToJsonSchemaConverter } from "@orpc/valibot";

import { authRouter } from "./auth/router";
import { clubRouter } from "./club/router";
import { env } from "./config/env";
import { highscoreRouter } from "./highscore/router";
import { runMigrations } from "./lib/db";
import { flushEmails } from "./lib/email";
import { setupJobs } from "./lib/jobs";
import { logger } from "./lib/logger";
import { CookiesPlugin } from "./lib/orpc/cookies";
import { CsrfProtectionPlugin } from "./lib/orpc/csrf-protection";
import { connectRedis, redis } from "./lib/redis";
import { lobbyRouter } from "./lobby/router";
import { signalingRouter } from "./signaling/router";
import { captureError, flushErrors } from "./telemetry/capture";
import { adminRouter, telemetryRouter } from "./telemetry/router";
import { apiVersion, telemetryService } from "./telemetry/service";
import { updateRouter } from "./update/router";
import { userRouter } from "./user/router";
import { webrtcRouter } from "./webrtc/router";

process.on("unhandledRejection", (reason) => {
  logger.error(reason, "Unhandled promise rejection");
  captureError(reason, "unhandledRejection");
});

process.on("uncaughtException", (error) => {
  logger.error(error, "Uncaught exception");
  captureError(error, "uncaughtException");
});

const router = {
  auth: authRouter,
  user: userRouter,
  club: clubRouter,
  lobby: lobbyRouter,
  highscore: highscoreRouter,
  update: updateRouter,
  signaling: signalingRouter,
  webrtc: webrtcRouter,
  telemetry: telemetryRouter,
  admin: adminRouter,
};

await runMigrations();
await telemetryService.addRelease(apiVersion);
// Not awaited: it keeps trying until Redis is there, and requests are served without it.
connectRedis().catch((error: unknown) => logger.error(error, "Redis connection gave up"));
setupJobs();

const allowedOrigins = [
  env.APP_URL,
  // The game: Vite dev server, packaged Electron app, and the Tauri builds still installed.
  "http://localhost:1420",
  "app://tuneperfect",
  "tauri://localhost",
  "http://tauri.localhost",
];

const plugins = [
  new CORSPlugin({
    origin: (origin) => {
      if (allowedOrigins.includes(origin)) {
        return origin;
      }

      // Unknown origins get no Access-Control-Allow-Origin header at all.
      return null;
    },
    credentials: true,
    allowHeaders: ["Content-Type", "Authorization"],
    exposeHeaders: ["Content-Type", "Authorization"],
  }),
  new ResponseHeadersPlugin(),
  new CsrfProtectionPlugin({
    allowedOrigin: allowedOrigins,
  }),
  new StrictGetMethodPlugin(),
  new CookiesPlugin(),
];

const rpcHandler = new RPCHandler(router, {
  plugins,
});

const openAPIHandler = new OpenAPIHandler(router, {
  plugins: [
    ...plugins,
    new OpenAPIReferencePlugin({
      schemaConverters: [new experimental_ValibotToJsonSchemaConverter()],
      specGenerateOptions: {
        info: {
          title: "Tune Perfect",
          version: "1.0.0",
        },
        servers: [{ url: "/v1.0" }],
      },
      docsConfig: {
        url: "/v1.0/spec.json",
      },
    }),
  ],
});

const server = Bun.serve({
  hostname: env.API_BIND_ADDRESS,
  port: env.PORT,
  async fetch(request) {
    const rpcResponse = await rpcHandler.handle(request, {
      prefix: "/rpc",
      context: {
        headers: request.headers,
      },
    });

    if (rpcResponse.matched) {
      return rpcResponse.response;
    }

    const openAPIResponse = await openAPIHandler.handle(request, {
      prefix: "/v1.0",
      context: {
        headers: request.headers,
      },
    });

    if (openAPIResponse.matched) {
      return openAPIResponse.response;
    }

    const path = new URL(request.url).pathname;
    if (path === "/") {
      return new Response("Hello World", { status: 200 });
    }

    return new Response("Not found", { status: 404 });
  },
});

logger.info(`Server is running on ${server.url}`);

let shuttingDown = false;
const shutdown = async () => {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;

  logger.info("Shutting down gracefully...");

  // Stop accepting new connections and drain in-flight requests.
  await server.stop();

  await Promise.allSettled([flushErrors(), flushEmails()]);
  // Not quit(): that waits for an answer, forever when Redis is gone.
  if (redis.isOpen) redis.destroy();

  process.exit(0);
};

const onShutdown = () => {
  shutdown().catch((error: unknown) => {
    logger.error(error, "Graceful shutdown failed");
    process.exit(1);
  });
};
process.on("SIGINT", onShutdown);
process.on("SIGTERM", onShutdown);

export type Client = RouterClient<typeof router>;
