import { parseEnv } from "node:util";

// Run in apps/api so Bun applies the same .env file precedence and shell overrides as the API.
const example = parseEnv(await Bun.file(".env.example").text());
const { JWT_SECRET, TURN_SECRET, TURN_URLS } = process.env;

if (!JWT_SECRET?.trim() || JWT_SECRET === example.JWT_SECRET) {
  console.warn(
    "Set a unique JWT_SECRET in apps/api/.env before sharing the tunnel. Generate one with openssl rand -hex 32.",
  );
}

const missing = [];
if (!TURN_SECRET?.trim()) missing.push("TURN_SECRET");
if (!TURN_URLS?.split(",").some((url) => url.trim())) missing.push("TURN_URLS");
if (missing.length) {
  console.warn(
    `WebRTC has no TURN relay fallback. Set ${missing.join(" and ")} in apps/api/.env. For local Docker Compose, use the values from apps/api/.env.example.`,
  );
}
