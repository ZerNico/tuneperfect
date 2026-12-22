# App (Companion) — Agent Guide

## Package Identity

- **`@tuneperfect/app`** — Companion web app for the karaoke game (mobile-friendly SPA)
- **Stack**: Solid 2, TanStack Router, TanStack Query + oRPC, ui-sdk (`@ui-sdk/solid`), Tailwind CSS v4 + `cn`, Valibot
- See "Solid 2" below before writing reactive code
- Connects to API via oRPC (HTTP) and to game client via WebRTC (guest side)
- Features: auth, lobby management, clubs, song browsing, profile editing

## Setup & Run

```bash
bun run --bun vite dev             # dev server (port 3001)
bun run --bun vite build           # production build
```

Requires `.env` (run `bun run tuneperfect setup` from the repository root): `VITE_API_URL`, `VITE_WEB_URL`

## Patterns & Conventions

### File organization

```
src/
├── components/           # Reusable UI components
│   ├── ui/               # Generic primitives on ui-sdk (button, input, dialog, menu, toast, avatar, card)
│   └── *.tsx             # Feature components (header, footer, oauth logins)
├── contexts/             # SolidJS contexts (game-client WebRTC)
├── hooks/                # Custom hooks (use-song-search)
├── i18n/                 # Translation dictionaries (en.ts, de.ts)
├── lib/
│   ├── webrtc/           # WebRTC guest connection logic
│   └── utils/            # Utility functions (error, try-catch)
├── routes/               # TanStack file-based routes, guards, loaders and search validation
├── screens/              # Default-exported screen for each route, at the same relative path
└── stores/               # Reactive stores (connection)
```

### Route layout groups

Keep route modules thin so screen edits hot-reload independently. Screens use `getRouteApi("/path")` for typed search and params, never an import from `routes/`. Layouts that only render an outlet can use `component: Outlet` directly.

Routes use TanStack Router layout prefixes:

- `_auth/` — requires authentication (profile, lobby, clubs)
- `_no-auth/` — public pages (sign-in, sign-up, forgot-password)
- `_auth/_lobby/` — requires active lobby connection
- `_auth/_lobby/_connected/` — requires active WebRTC connection to game
- `_auth/_no-lobby/` — auth pages without active lobby

### Component patterns

- ✅ **DO**: Use functional components with `cva` variants — see `src/components/ui/button.tsx`
- ✅ **DO**: Build accessible primitives on ui-sdk (`@ui-sdk/solid/<component>`, docs in
  `node_modules/@ui-sdk/solid/docs/components/*.md`), styled with Tailwind through its `data-*` state attributes —
  see `src/components/ui/dialog.tsx`
- ✅ **DO**: Merge classes with `cn(...)` from `~/lib/cn` (the `cn` package, clsx + tailwind-merge in one, told about our own utilities: add new `text-*`/`bg-*`-like ones there), with `props.class` last. A pixel size passed in after a text colour needs the type hint (`text-[length:11px]`): `text-[11px]` reads as a colour to `cn` and replaces it
- ✅ **DO**: Use `~/` path alias for imports
- ✅ **DO**: Use TanStack Form for forms with Valibot validation, through the local adapter `~/lib/form` (same API as
  `@tanstack/solid-form`, which has no Solid 2 version yet)
- ✅ **DO**: Handle errors with `tryCatch` utility — see `src/lib/utils/try-catch.ts`

### Solid 2

Solid's own reference ships in `node_modules/solid-js/CHEATSHEET.md`; read it before writing reactive code.

- **Batching**: a setter's new value is only readable after the flush. Code that writes and then reads back in the same
  handler needs a plain variable. The connection controller, for example, makes decisions synchronously and sends snapshots to Solid. Tests call `flush()` before asserting
- **Effects** are split: `createEffect(() => tracked, (value, previous) => sideEffect)`. Return cleanups from the
  second function. Writing signals in the first one throws, and so does writing one while the owner is disposed
  (unless it's created with `ownedWrite: true`)
- **Async**: reading query data that's still loading suspends to the nearest `<Loading>`. Give lists their own
  `<Loading>` and read async data only in JSX, memos or an effect's first function, never untracked
- `onMount` → `onSettled` (return the cleanup), `<Context.Provider>` → `<Context>`, `Index` → `<For keyed={false}>`,
  `Key` → `<For keyed={(item) => item.id}>`, HTML attributes are lowercase (`maxlength`, `tabindex`) and `aria-*`
  take strings
- **Dev diagnostics**: Solid 2 logs `[CODE]` warnings with repair guides in the console
- `@tanstack/solid-virtual` has no Solid 2 version either: use `@tuneperfect/solid/virtual`

### ui-sdk

- Popups (dialog, alert dialog, menu, toast) open in the browser's top layer, above everything else. Centre a dialog
  with `inset-0 m-auto h-fit` (ui-sdk resets `inset` on its popovers)
- Dialogs and menus use `presentation="auto"`: a sheet from the bottom on small touch screens, swiped away to
  close. Pass `presentation="dialog"` for content that's dragged itself (image crop). Alert dialogs have no sheet
- Confirmations: `await confirm({ title, description, intent })` from `~/lib/dialog`; toasts: `notify()` from
  `~/lib/toast`
- Menu items keep the menu open while a returned Promise runs; `DropdownMenu.Item` doesn't return it

### oRPC client

- Client configured in `src/lib/orpc.ts` with auto-refresh on 401
- Use `client.<domain>.<method>.call()` for direct calls
- Use `client.<domain>.<method>.queryOptions()` with TanStack Query for reactive data
- Session managed via `src/lib/auth.ts` → `sessionQueryOptions()`

### i18n

- Dictionaries: `src/i18n/en.ts`, `src/i18n/de.ts`
- Type-safe flat keys via `@solid-primitives/i18n`
- Access via `t("section.key")` — setup in `src/lib/i18n.ts`
- Template interpolation: `t("key", { variable: value })`

### Auth

- Cookie-based JWT auth (httpOnly cookies set by API)
- `src/lib/session-client.ts` shares a refresh on `UNAUTHORIZED` via `ClientRetryPlugin`. Sign-in and sign-out wait for pending cookie writes and cancel previous requests. Temporary failures must not clear the session.
- Session expiry dispatches `session:expired` custom event
- Protected routes check session in layout route loaders

### WebRTC (guest side)

- App acts as **guest** in WebRTC connections (game is host)
- Connection lifecycle and reconnects: `src/lib/webrtc/connection-controller.ts` (test with fake peers and timers). `src/stores/connection.ts` connects it to the browser and exposes the current view as Solid accessors.
- Guest connection: `src/lib/webrtc/guest-connection.ts`
- Contracts from `@tuneperfect/webrtc` package

## Key Files

| File                           | Purpose                                         |
| ------------------------------ | ----------------------------------------------- |
| `src/main.tsx`                 | App entry — QueryClient, Router, DialogProvider |
| `src/lib/orpc.ts`              | oRPC client with auto-refresh                   |
| `src/lib/auth.ts`              | Session query options                           |
| `src/lib/i18n.ts`              | i18n setup                                      |
| `src/lib/config.ts`            | Runtime config from env vars                    |
| `src/lib/toast.ts`             | Toasts (`notify`, on ui-sdk's toaster)          |
| `src/lib/dialog.tsx`           | Confirmations (`confirm`, ui-sdk alert dialog)  |
| `src/lib/form.tsx`             | TanStack Form adapter for Solid 2               |
| `src/stores/connection.ts`     | WebRTC connection store (guest)                 |
| `src/contexts/game-client.tsx` | Game client context (WebRTC)                    |
| `src/routes/_auth.tsx`         | Auth layout (session guard)                     |
| `src/routes/_no-auth.tsx`      | Public layout                                   |
| `src/i18n/en.ts`               | English dictionary (source of truth for keys)   |

## JIT Index Hints

```bash
rg -n "export default function\|export function" src/components/   # find components
rg -n "createFileRoute\|createRoute" src/routes/                   # find routes
rg -n "client\." src/routes/ src/screens/                           # find API calls in guards and screens
rg -n "t\(" src/                                                    # find i18n usage
rg -n "export const use" src/hooks/                                # find hooks
```

## Common Gotchas

- `src/routeTree.gen.ts` is **auto-generated** — never edit it
- Env vars must use `VITE_` prefix for client-side access
- The `fetch` wrapper in oRPC includes `credentials: "include"` for cookies — don't remove
- WebRTC reconnection has exponential backoff — config from `@tuneperfect/webrtc/utils`

## Pre-PR Checks

```bash
bun run lint apps/app && bun run format:check apps/app && cd apps/app && bun run --bun vite build
```
