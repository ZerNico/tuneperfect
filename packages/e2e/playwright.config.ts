import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { chromium, defineConfig } from "@playwright/test";

const { E2E_DIR, E2E_POSTGRES_PORT, E2E_REDIS_PORT } = process.env;
if (!E2E_DIR || !E2E_POSTGRES_PORT || !E2E_REDIS_PORT) throw new Error("Run bun run test:e2e from the repository root");
const api = "http://127.0.0.1:42302";
const phone = "http://127.0.0.1:42301";
// The API only takes error reports of versions it was deployed as.
const game = JSON.parse(readFileSync("../../apps/game/package.json", "utf8")) as { version: string };
const frontend = { VITE_API_URL: api, VITE_APP_URL: phone, VITE_WEB_URL: phone };

export default defineConfig({
  testMatch: "*.spec.ts",
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  outputDir: join(E2E_DIR, "results"),
  reporter: "list",
  use: {
    baseURL: phone,
    channel: existsSync(chromium.executablePath()) ? undefined : "chrome",
    locale: "en-US",
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  },
  webServer: [
    {
      cwd: "../../apps/api",
      command: "bun --no-env-file src/index.ts",
      url: api,
      env: {
        NODE_ENV: "development",
        API_BIND_ADDRESS: "127.0.0.1",
        PORT: "42302",
        API_URL: api,
        APP_URL: phone,
        COOKIE_DOMAIN: "127.0.0.1",
        POSTGRES_URL: `postgresql://postgres:test@127.0.0.1:${E2E_POSTGRES_PORT}/tuneperfect_test`,
        REDIS_URL: `redis://127.0.0.1:${E2E_REDIS_PORT}`,
        JWT_SECRET: crypto.randomUUID(),
        UPLOADS_PATH: join(E2E_DIR, "uploads"),
        EMAIL_SMTP_URL: "smtp://127.0.0.1:1",
        EMAIL_FROM: "test@example.invalid",
        SUPPORT_EMAIL: "test@example.invalid",
        GOOGLE_CLIENT_ID: "test",
        GOOGLE_CLIENT_SECRET: "test",
        DISCORD_CLIENT_ID: "test",
        DISCORD_CLIENT_SECRET: "test",
        VERSION: game.version,
        STUN_URL: "",
        TURN_URLS: "",
      },
    },
    {
      cwd: "../../apps/app",
      command: "node ../../packages/e2e/vite.ts",
      url: phone,
      env: frontend,
    },
    {
      cwd: "../../apps/game",
      command: "node ../../packages/e2e/vite.ts",
      url: "http://localhost:1420",
      env: frontend,
    },
  ],
});
