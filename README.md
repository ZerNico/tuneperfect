# Tune Perfect

[tuneperfect.org](https://tuneperfect.org/)

A modern karaoke game that brings the party to your living room. Perfect your pitch, compete with friends, and have a blast!

## Features

- 🎤 Real-time pitch detection with instant feedback
- 🎮 Party modes for competitive fun
- 👥 Online accounts and lobbies
- 🎛️ Customizable settings
- 🏆 Score tracking and leaderboards
- 🖥️ Cross-platform support (Windows, macOS, Linux)

## Screenshots

<img src="apps/web/public/images/home.webp" alt="Home Screen" width="800" style="max-width: 100%; height: auto;" />
<img src="apps/web/public/images/game.webp" alt="Game Screen" width="800" style="max-width: 100%; height: auto;" />
<img src="apps/web/public/images/list.webp" alt="Song List" width="800" style="max-width: 100%; height: auto;" />

## Download

Download the game from [tuneperfect.org](https://tuneperfect.org).

## Development

### Prerequisites

- [Bun](https://bun.sh/docs/installation), [Docker Compose](https://docs.docker.com/compose/install/) and [Caddy](https://caddyserver.com/docs/install)
- [Node.js](https://nodejs.org/) 24+ for type-aware linting
- [Rust](https://rustup.rs/) for the desktop game and the companion's WebAssembly pitch analyzer
- [mkcert](https://github.com/FiloSottile/mkcert#installation) for local HTTPS, or [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/) for [phone testing](#test-with-a-phone)

### Setup

From the repository root, install dependencies and copy each app's example to `.env`. This leaves existing files untouched. If you already have a checkout, compare your files with the examples for newly added settings.

```bash
bun install
rustup target add wasm32-unknown-unknown
for app in api app game web; do
  if [ ! -f "apps/$app/.env" ]; then
    cp "apps/$app/.env.example" "apps/$app/.env"
  fi
done
```

### Checks

```bash
bun run --cwd apps/game native:build  # once after cloning, to generate the Electron addon's declarations
bun run typecheck                    # all apps and packages, including the Electron main process
bun run test                         # workspace tests, including the pitch WASM build
bun run lint .
bun run format:check .
```

`bun run test` includes [TanStack Oracles](packages/oracles/README.md). Independent models check library rescans, the queue, singer assignments, scoring, round lifecycle, live pitch timing, party modes, WebRTC recovery and session refresh. Mutation testing is opt-in.

Oxlint uses the native TypeScript and promise rules from Cloudflare’s preset, with Solid-specific JSX checks instead of React rules. TypeScript compilation stays separate.

Shared dependency versions live in the root Bun catalog. Use `catalog:` for those packages and `workspace:*` for local ones. The TypeScript defaults are in `packages/typescript-config`, with a separate Solid preset for the three frontends.

### End-to-end tests

Run the real API, Electron game and a phone-sized Chromium browser together. These tests use a temporary Electron profile, a generated silent song, a simulated singer and disposable PostgreSQL and Redis containers. No microphone, external account, email delivery or local dev database is needed. Leave ports 1420, 42301 and 42302 free.

```bash
bun run --cwd apps/game native:build
bun run --cwd packages/pitch build
bunx --no-install playwright install chromium
bun run test:e2e                      # Docker Compose and a graphical session required
# Headless Linux: xvfb-run -a bun run test:e2e
```

### Environment variables

**Generate your own `JWT_SECRET`** with `openssl rand -hex 32` and paste the result into `apps/api/.env`. The example signing key is public. Do not reuse it for a public tunnel, commit `.env` files or put secrets in `VITE_` variables.

The other local service defaults in [apps/api/.env.example](apps/api/.env.example) match [docker-compose.dev.yml](docker-compose.dev.yml):

- **Database and email:** Keep `POSTGRES_URL`, `REDIS_URL`, `EMAIL_SMTP_URL`, `EMAIL_FROM` and `SUPPORT_EMAIL` as provided. Find verification and password reset emails in [Mailpit](http://localhost:8025).
- **WebRTC:** Copy `STUN_URL`, `TURN_URLS` and `TURN_SECRET` together. The example `TURN_SECRET` matches coturn's `--static-auth-secret` and is for local development only. Unlike `JWT_SECRET`, don't change it on just one side. Without both `TURN_URLS` and `TURN_SECRET`, direct connections can still work but there is no TURN relay fallback. `TURN_CREDENTIAL_TTL` defaults to 86400 seconds.
- **Sign-in:** Keep the Google and Discord client ID and secret entries in the file. The API expects them to be present, but only OAuth sign-in needs real provider credentials. Email and password work without them.
- **URLs and optional features:** Keep the local URLs and cookie domain from the examples. The [companion](apps/app/.env.example), [game](apps/game/.env.example) and [website](apps/web/.env.example) need no extra credentials for local testing. Leave `POSTHOG_TOKEN` and `VITE_POSTHOG_TOKEN` empty to disable analytics. API release and migration settings can stay at their example values.

### Start development

```bash
docker compose -f docker-compose.dev.yml up -d
```

For a real phone, continue to [Test with a phone](#test-with-a-phone). For local HTTPS, run `mkcert -install` once and add the following entry to `/etc/hosts`:

```text
127.0.0.1 tuneperfect.localhost api.tuneperfect.localhost app.tuneperfect.localhost
```

Start Caddy and all apps with automatically generated local certificates:

```bash
bun run tuneperfect dev
```

To run only specific apps:

```bash
bun run tuneperfect dev --filter game
```

### Test with a phone

After [setup](#setup), start the Docker services and make sure `cloudflared` is on your PATH (`brew install cloudflared` on macOS). For an older checkout, check the [WebRTC settings](#environment-variables) in `apps/api/.env` before starting.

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

## Contributing

Contributions are welcome! Feel free to submit issues and pull requests.

## License

[MIT](LICENSE)
