# TunePerfect: Agent Guide

Karaoke game: an Electron desktop game, a phone companion web app, an API and a website.
Monorepo with Bun workspaces and Turborepo. TypeScript everywhere, Rust for audio and song parsing.

**Read the nearest `AGENTS.md` before working in a workspace.** This file only has what applies everywhere.

| Workspace                    | Purpose                                                | Dev port |
| ---------------------------- | ------------------------------------------------------ | -------- |
| `apps/game`                  | Desktop game (Electron, Solid 2, Rust addon)           | 1420     |
| `apps/app`                   | Phone companion (Solid 2 SPA)                          | 3001     |
| `apps/api`                   | HTTP API (Bun, oRPC, Drizzle, PostgreSQL, Redis)       | 3002     |
| `apps/web`                   | Website (Solid 2, TanStack Start SSR)                  | 3000     |
| `packages/webrtc`            | Phone ↔ game connection and its oRPC contracts         |          |
| `packages/pitch`             | Pitch analysis (Rust, native and WebAssembly)          |          |
| `packages/solid`             | Solid helpers shared by game and app                   |          |
| `packages/telemetry`         | What the game may send about errors and usage          |          |
| `packages/email`             | Email templates (React Email)                          | 3003     |
| `packages/cli`               | `bun run tuneperfect …`: setup and the dev environment |          |
| `packages/oracles`           | Model-based tests for the queue, scoring, WebRTC, …    |          |
| `packages/e2e`               | Playwright journeys through the real API, game and app |          |
| `packages/typescript-config` | Shared TypeScript settings                             |          |

## Commands

```bash
bun install
bun run tuneperfect setup      # creates missing .env files, never overwrites one
bun run tuneperfect dev        # Caddy + all apps on https://*.tuneperfect.localhost
bun run tuneperfect dev --filter game --filter api

bun run check                  # everything below: run it before calling work done
bun run lint .                 # Oxlint, type-aware
bun run format                 # Oxfmt
bun run typecheck
bun run test
bun run test:e2e               # needs Docker, see docs/development.md
```

- After a fresh clone, `bun run --cwd apps/game native:build` generates the declarations the type checks need
- Scope while iterating: `bun run test --filter=@tuneperfect/app`, `bun run lint apps/app`
- Rust changes also need `cargo clippy --locked --all-targets -- -D warnings` and `cargo test` in the crate
  (`apps/game/native`, `packages/pitch/rust`), like CI runs them. `packages/pitch` has WebAssembly-only code that only
  `bun run build` there compiles

## Conventions

- **Validation**: Valibot at every boundary (API input, env, forms, stored files, messages from phones)
- **RPC**: oRPC for the API, the game's main process and phone ↔ game. Contracts are typed end to end, no hand-written DTOs
- **Released games stay in use.** They must keep working with the deployed API and phone app: new contract or signal fields
  are optional, existing output shapes don't change
- **Frontends**: file-based TanStack Router with thin route files, the UI lives in `src/screens/<same path>.tsx`.
  Never edit `routeTree.gen.ts`
- **Styling**: Tailwind CSS v4, `cva` for variants, `cn` from the app's own `~/lib/cn` (it knows that app's utilities).
  Icons through `unplugin-icons`
- **Text users read** is in `src/i18n/en.ts` and `de.ts` (game and app), always both. No `;` and no `—` in it
- **Comments** say why, not what. Most code needs none
- **Tests** sit next to the code (`*.test.ts`): `bun:test` in the API, CLI, pitch and webrtc, Vitest where Solid runs

## Solid 2

The three frontends run Solid **2**. It isn't React and it isn't Solid 1, and habits from either cause most bugs here.
Read `node_modules/solid-js/CHEATSHEET.md` before writing reactive code.

- **Derive, don't sync.** `createMemo` for derived state, `createSignal(() => …)` for state that starts over when its input
  changes. An effect that writes a signal other code reads renders one stale frame
- **Async** is a memo that returns a promise, read under `<Loading>` and `<Errored>`. TanStack Query for data from the API
- **Effects** take two functions, `createEffect(compute, apply)`: read in the first, act in the second and return its cleanup.
  They don't compare, so put a memo in front when only a real change should run them
- **Setters are batched**: a new value is readable after the flush. Work out the next state in locals, write once
- **Component setup and teardown** is `onSettled` returning a cleanup
- **`untrack` is for deliberate one-off captures**, never to silence a warning
- **Keep the dev console free of `[CODE]` diagnostics.** They find real bugs, and each links a repair guide

## Dependencies

- Versions used by more than one workspace are in the root `catalog`: reference them as `catalog:`, local packages as `workspace:*`
- Declare what a workspace imports in its own `package.json`, even when it happens to resolve without
- `bunfig.toml` only accepts releases that are at least three days old. Take the previous version instead of lowering that
- `bun update` leaves transitive versions alone. When `bun audit` reports those, re-resolve `bun.lock` and check that
  `configVersion` stays 0: the Docker builds take their `node_modules` layout from it

## Security

- Never commit `.env` files or generated secrets. New variables go in the workspace's `.env.example`
- `VITE_` variables end up in the browser. Secrets only ever go in `apps/api/.env`
- Compare URLs with `new URL(…).origin`, never by string or with another parser
- Store tokens hashed, and answer the same way whether or not an account exists

## Git

- One branch per feature in the main checkout, one commit per logical change (`fix(game): …`, `feat(api): …`)
- Never commit build output (`*.wasm`, `*.node`, `dist`)
- Pull requests: a few summary bullets and what reviewers must know

<!-- BEGIN:turborepo-agent-rules -->

# This is NOT the Turborepo you know

Turborepo configuration, task behavior, and CLI commands can vary between installed versions and may differ from your training data. Resolve the `turbo` package from this file's directory or relevant workspace; in monorepos, it may not be visible from the repository root. For example, run `node -p "require.resolve('turbo/package.json')"` from a workspace that depends on `turbo`.

Read `docs/README.md` inside that installed package first, then read the relevant pages from its `docs/` directory before changing Turborepo configuration or commands. Heed deprecation notices. These bundled docs match the installed package version and are available without network access.

This block is written and re-added by `turbo` before repository-scoped commands when an AI agent is detected. In the Turborepo source repository, its template is defined in `crates/turborepo-cli/src/cli/agent_guidance.rs`. Removing the managed block while updates are enabled means a later qualifying invocation will add it again. Set `"agentGuidance": false` in the root `turbo.json` or `turbo.jsonc` to opt out; this does not remove an existing block. Keep the block committed with your work to avoid an uncommitted change on the next agent invocation.
<!-- END:turborepo-agent-rules -->
