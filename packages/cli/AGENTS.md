# CLI Package — Agent Guide

## Package Identity

- **`@tuneperfect/cli`** — Developer CLI tool for local development
- Built with [Clerc](https://github.com/mrozio13pl/clerc) command framework
- Single entry point: `src/index.ts`

## Usage

```bash
bun run tuneperfect setup                        # create missing app .env files
bun run tuneperfect dev                          # start full dev environment
bun run tuneperfect dev --filter game --filter api  # start subset of apps
bun run tuneperfect dev --tunnel                 # temporary phone access for app, API and game
```

## What It Does

`setup` creates missing `apps/*/.env` files from their examples. It generates a fresh `JWT_SECRET` only when creating the API file and keeps the local Compose `TURN_SECRET` unchanged. Never overwrite existing files or print secrets.

The `dev` command:

1. Generates local TLS certificates via `mkcert` (stored in `.tmp/certs/`)
2. Starts Caddy reverse proxy (reads `Caddyfile` in project root)
3. Starts Turborepo dev for all (or filtered) apps

`--tunnel` uses `src/tunnel.ts` and `Caddyfile.tunnel` instead. It runs cloudflared against a loopback-only Caddy gateway, verifies POST streaming and starts the app, API and game with per-process URL overrides. The QR code and email links use the public origin directly. Only the API handles authentication. The random streaming probe path is only for startup. Use `bun test` in this workspace for local-only tests (the gateway test needs Caddy). Starting a real tunnel exposes a public URL.

## Patterns & Conventions

- ✅ **DO**: Add new CLI commands using Clerc's `.command()` + `.on()` pattern
- ✅ **DO**: Use `Bun.spawn` for child processes (not `child_process`)
- The CLI runs via `bun run ./node_modules/@tuneperfect/cli/src/index.ts` from root

## Key Files

| File           | Purpose                               |
| -------------- | ------------------------------------- |
| `src/index.ts` | CLI entry — all commands defined here |

## Pre-PR Checks

```bash
bun run lint packages/cli && bun run format:check packages/cli
```
