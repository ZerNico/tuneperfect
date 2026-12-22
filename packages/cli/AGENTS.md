# CLI: Agent Guide

`bun run tuneperfect <command>` from the repository root, built with Clerc. Commands are defined in `src/index.ts`.

- `setup` creates missing `.env` files from their examples, with a new `JWT_SECRET` for the API. It must never overwrite a file or print a secret. `TURN_SECRET` stays as in the example, because the Compose TURN server uses it
- `dev` makes certificates with mkcert (`.tmp/certs/`), then starts Caddy (`Caddyfile`) and Turborepo. `--filter` picks apps
- `dev --tunnel` (`src/tunnel.ts`, `Caddyfile.tunnel`) gives phones a public address through cloudflared. It starts the app, API and game with changed URLs for that run only

`bun test` stays local, its gateway test needs Caddy. Starting a real tunnel publishes a URL, so only do that when asked.
