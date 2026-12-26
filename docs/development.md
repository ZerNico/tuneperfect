# Development

Set up the repository as described in the [README](../README.md#development) first. How the code is organised is in [AGENTS.md](../AGENTS.md) and the `AGENTS.md` of each app and package.

## Test with a phone

After [setup](../README.md#development), start the Docker services and make sure `cloudflared` is on your PATH (`brew install cloudflared` on macOS). For an older checkout, check the [WebRTC settings](#environment-variables) in `apps/api/.env` before starting.

```bash
bun run tuneperfect dev --tunnel
```

This starts the API, companion and game together. It doesn't need mkcert, a Cloudflare account, a custom domain or a certificate on the phone. Leave ports 3001–3003 and 1420 free and keep both devices on the same Wi-Fi for WebRTC.

The CLI sets the public URLs and cookie domain for this run only. When it detects a private IPv4 address it also supplies LAN addresses for STUN and TURN, but **it does not supply `TURN_SECRET`**. Cloudflare carries the web app and signaling, not a WebRTC relay.

1. Scan the lobby QR code, or open the `/join` URL shown in the game and enter the lobby code.
2. Sign in with a local test account. Use email and password, as OAuth callbacks aren't registered for temporary hostnames. Password reset and email verification links open directly in any browser. Each run gets a new hostname, so request fresh links after restarting.
3. For singing, add a phone slot under Settings → Microphones and pick your lobby player for that slot. Allow microphone access when the song starts.

The HTTPS endpoint is **public**, not restricted to your Wi-Fi. Anyone with the URL can reach the development app (including Vite source and hot reload) and its API. Normal app authentication still applies. Use test data only and press Ctrl+C to close the tunnel when you're done.

Startup waits up to two minutes for DNS and checks that POST events stream before starting the game. [Quick Tunnels don't guarantee SSE](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/), so an unsuccessful check stops the command rather than leaving phones unable to connect. Run without `--filter` in tunnel mode.

## Checks

```bash
bun run --cwd apps/game native:build  # once after cloning, to generate the Electron addon's declarations
bun run typecheck                    # all apps and packages, including the Electron main process
bun run test                         # workspace tests, including the pitch WASM build
bun run lint .
bun run format:check .
bun run check                        # all of the above
```

`bun run test` includes [TanStack Oracles](../packages/oracles/README.md). Independent models check library rescans, the queue, singer assignments, scoring, round lifecycle, live pitch timing, party modes, WebRTC recovery and session refresh. Mutation testing is opt-in.

Oxlint uses the native TypeScript and promise rules from Cloudflare’s preset, with Solid-specific JSX checks instead of React rules. TypeScript compilation stays separate.

Shared dependency versions live in the root Bun catalog. Use `catalog:` for those packages and `workspace:*` for local ones. The TypeScript defaults are in `packages/typescript-config`, with a separate Solid preset for the three frontends.

## End-to-end tests

Run the real API, Electron game and a phone-sized Chromium browser together. These tests use a temporary Electron profile, a generated silent song, a simulated singer and disposable PostgreSQL and Redis containers. No microphone, external account, email delivery or local dev database is needed. Leave ports 1420, 42301 and 42302 free.

```bash
bun run --cwd apps/game native:build
bun run --cwd packages/pitch build
bunx --no-install playwright install chromium
bun run test:e2e                      # Docker Compose and a graphical session required
# Headless Linux: xvfb-run -a bun run test:e2e
```

## Environment variables

For an existing checkout, compare your `.env` files with the examples for new settings. If `apps/api/.env` still uses the public example `JWT_SECRET`, replace it with a unique value before sharing a tunnel. Never commit `.env` files or put secrets in `VITE_` variables.

The other local service defaults in [apps/api/.env.example](../apps/api/.env.example) match [docker-compose.dev.yml](../docker-compose.dev.yml):

- **Database and email:** Keep `POSTGRES_URL`, `REDIS_URL`, `EMAIL_SMTP_URL`, `EMAIL_FROM` and `SUPPORT_EMAIL` as provided. Find verification and password reset emails in [Mailpit](http://localhost:8025).
- **WebRTC:** Copy `STUN_URL`, `TURN_URLS` and `TURN_SECRET` together. The example `TURN_SECRET` matches coturn's `--static-auth-secret` and is for local development only. Unlike `JWT_SECRET`, don't change it on just one side. Without both `TURN_URLS` and `TURN_SECRET`, direct connections can still work but there is no TURN relay fallback. `TURN_CREDENTIAL_TTL` defaults to 86400 seconds.
- **Sign-in:** Keep the Google and Discord client ID and secret entries in the file. The API expects them to be present, but only OAuth sign-in needs real provider credentials. Email and password work without them.
- **URLs and optional features:** Keep the local URLs and cookie domain from the examples. The [companion](../apps/app/.env.example), [game](../apps/game/.env.example) and [website](../apps/web/.env.example) need no extra credentials for local testing. API release and migration settings can stay at their example values.
