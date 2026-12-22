# TunePerfect — Agent Guide

## Project Snapshot

- **Monorepo** (Bun workspaces + Turborepo) — karaoke/singing game platform
- **Stack**: TypeScript (SolidJS, Vite), Electron + Rust (napi-rs), Bun runtime, PostgreSQL, Redis
- **Linter/Formatter**: Oxc (`oxlint.config.mts`, `.oxfmtrc.json`)
- Sub-packages have their own `AGENTS.md` — always check the nearest one first

## Setup

```bash
bun install                         # install all workspace deps
bun run tuneperfect setup           # create missing app .env files and generate the API signing key
bun run dev                         # turbo dev (all apps in parallel)
bun run tuneperfect dev             # dev via CLI (starts Caddy + turbo)
bun run tuneperfect dev --filter game --filter api  # subset
bun run build                       # turbo build all
```

Local dev uses Caddy as reverse proxy with mkcert TLS:

- `tuneperfect.localhost` → web (:3000)
- `app.tuneperfect.localhost` → app (:3001)
- `api.tuneperfect.localhost` → api (:3002)

## Universal Conventions

- **Formatting**: Oxfmt — 2-space indent, 120 line width, LF endings
- **Validation**: Valibot everywhere (API, env, forms, stores)
- **RPC**: oRPC for API client/server and WebRTC peer-to-peer communication
- **Routing**: TanStack Router (SolidJS) with file-based routes in all frontends
- **Styling**: Tailwind CSS v4 with `cva` for component variants
- **Solid 2** everywhere (app, web, game): read `node_modules/solid-js/CHEATSHEET.md` before writing reactive code, and see the "Solid 2" notes in each app's AGENTS.md
- **UI primitives**: ui-sdk (`@ui-sdk/solid`) in app and for the game's toasts; the game keeps its own controller-driven components
- **Class names**: `cn` (replaces clsx + tailwind-merge), through each app's `~/lib/cn` (it knows that app's own utilities)
- **Icons**: `unplugin-icons` with Lucide + custom SVG collections
- **i18n**: `@solid-primitives/i18n` with flat dictionary pattern (app & game)
- **Tests**: `bun:test` unit tests in `apps/api` (colocated `src/**/*.test.ts`, preload mocks in `apps/api/test/setup.ts`) — run via `bun run test` (turbo) or `bun test` inside `apps/api`. `apps/game` has Vitest tests (`src/**/*.test.ts`, `electron/**/*.test.ts`), run with `bun run test` there

## Security & Secrets

- **Never** commit `.env` files — use `.env.example` as template
- API secrets go in `apps/api/.env` (server-only, no `VITE_` prefix)
- Client env vars **must** use `VITE_` prefix (`VITE_API_URL`, etc.)
- Auth uses JWT access tokens (cookie) + refresh tokens; see `apps/api/src/auth/`

## JIT Index

### Apps

| App         | Purpose                                | Port | AGENTS.md                                  |
| ----------- | -------------------------------------- | ---- | ------------------------------------------ |
| `apps/api`  | Bun HTTP API (oRPC + OpenAPI)          | 3002 | [apps/api/AGENTS.md](apps/api/AGENTS.md)   |
| `apps/game` | Electron desktop game (SolidJS + Rust) | 1420 | [apps/game/AGENTS.md](apps/game/AGENTS.md) |
| `apps/app`  | Companion web app (SolidJS SPA)        | 3001 | [apps/app/AGENTS.md](apps/app/AGENTS.md)   |
| `apps/web`  | Marketing website (SolidStart SSR)     | 3000 | [apps/web/AGENTS.md](apps/web/AGENTS.md)   |

### Packages

| Package           | Purpose                                      | AGENTS.md                                              |
| ----------------- | -------------------------------------------- | ------------------------------------------------------ |
| `packages/webrtc` | WebRTC connection utilities & oRPC contracts | [packages/webrtc/AGENTS.md](packages/webrtc/AGENTS.md) |
| `packages/solid`  | Shared Solid 2 crop and virtualizer helpers  | [packages/solid/AGENTS.md](packages/solid/AGENTS.md)   |
| `packages/email`  | React Email templates                        | [packages/email/AGENTS.md](packages/email/AGENTS.md)   |
| `packages/pitch`  | Pitch analysis (Rust, native + WebAssembly)  | [packages/pitch/AGENTS.md](packages/pitch/AGENTS.md)   |
| `packages/cli`    | Dev CLI (Clerc) — starts Caddy + turbo       | [packages/cli/AGENTS.md](packages/cli/AGENTS.md)       |

### Quick Find Commands

```bash
rg -n "functionName" apps/ packages/           # search across codebase
rg -n "export.*ComponentName" apps/*/src       # find a component
rg -n "os.prefix" apps/api/src                 # find API route groups
rg -n "createRootRouteWithContext\|createRoute\|createFileRoute" apps/*/src  # find routes
```

## Definition of Done

1. `bun run lint .` and `bun run format:check .` pass
2. TypeScript compiles without errors
3. Relevant app builds successfully: `bun run build --filter @tuneperfect/<app>`
4. `.env.example` updated if new env vars added

<!-- BEGIN:turborepo-agent-rules -->

# This is NOT the Turborepo you know

Turborepo configuration, task behavior, and CLI commands can vary between installed versions and may differ from your training data. Resolve the `turbo` package from this file's directory or relevant workspace; in monorepos, it may not be visible from the repository root. For example, run `node -p "require.resolve('turbo/package.json')"` from a workspace that depends on `turbo`.

Read `docs/README.md` inside that installed package first, then read the relevant pages from its `docs/` directory before changing Turborepo configuration or commands. Heed deprecation notices. These bundled docs match the installed package version and are available without network access.

This block is written and re-added by `turbo` before repository-scoped commands when an AI agent is detected. In the Turborepo source repository, its template is defined in `crates/turborepo-cli/src/cli/agent_guidance.rs`. Removing the managed block while updates are enabled means a later qualifying invocation will add it again. Set `"agentGuidance": false` in the root `turbo.json` or `turbo.jsonc` to opt out; this does not remove an existing block. Keep the block committed with your work to avoid an uncommitted change on the next agent invocation.
<!-- END:turborepo-agent-rules -->
