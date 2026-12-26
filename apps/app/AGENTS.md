# Companion App: Agent Guide

The website people open on their phone: lobbies, clubs, songs and the queue, remote control, and the phone as a microphone. A Solid 2 SPA that talks to the API over oRPC and to the game over WebRTC. Built for phones first.

```bash
bun run dev                # port 3001, needs .env
bun run test               # Vitest
```

## Routes

Route files hold guards, loaders and search validation. Screens read them with `getRouteApi("/path")` and never import from `routes/`: that would turn every edit into a full reload.

- `_no-auth/`: signed out (sign in, sign up, password reset)
- `_auth/`: signed in
- `_auth/_no-lobby/` and `_auth/_lobby/`: outside or inside a lobby
- `_auth/_lobby/_connected/`: with a connection to the game
- `_auth/admin/`: only for users with the role `admin`. The guard just hides it, the API checks every request. Its charts are TanStack Charts through the DOM host (`src/components/admin/chart.tsx`), because the Solid adapter needs Solid 1

## Data

- `client.<domain>.<method>.queryOptions()` for Query, `.call()` for a single call (`src/lib/orpc.ts`)
- Reading data that's still loading suspends to the nearest `<Loading>`. Give a list its own, so it doesn't hold the page
- `src/lib/session-client.ts` shares one token refresh between all requests. Sign-in and sign-out wait for pending cookie writes and cancel older requests
- Only a 401 ends the session. A network error must never clear it, that would also drop the game connection

## Connection to the game

- The phone is the guest: it opens the connection and the data channels. How it all fits together is in `packages/webrtc/AGENTS.md`
- `src/lib/webrtc/connection-controller.ts` decides about connecting and reconnecting in plain synchronous code, tested with fake peers and timers. `src/stores/connection.ts` turns its snapshots into signals
- Games of different versions connect. Check `connection.features()` before using something newer, and hide it if it's missing
- Queue and library state follows the game through `createGameSurface`: it reconnects, pauses in the background and says when an action failed
- `src/lib/phone-mic.tsx` analyses the microphone on the phone and only sends pitch frames. No audio leaves the phone

## Error reports

- `report(code, error)` (`src/lib/reports.ts`) sends an error if this phone's player agreed, without the session. Codes are in `packages/telemetry`
- The build is minified but keeps function names. The API turns its places into original files with the source maps deployed next to the bundles (`apps/api/src/telemetry/app-sources.ts`), so keep `sourcemap` on

## Interface

- Primitives in `src/components/ui/` are built on ui-sdk. Its docs are in `node_modules/@ui-sdk/solid/docs/components/`. Style through its `data-*` attributes
- ui-sdk popups open in the browser's top layer. Centre a dialog with `inset-0 m-auto h-fit`
- `presentation="auto"` makes dialogs and menus a bottom sheet on small touch screens. Use `"dialog"` for content that's dragged itself (image crop)
- Ask with `await confirm(...)` (`~/lib/dialog`), tell with `notify()` (`~/lib/toast`)
- A menu item stays open while the promise it returned runs
- Forms use `~/lib/form`, our Solid 2 adapter for TanStack Form, with Valibot. Virtual lists use `@tuneperfect/solid/virtual`. The official packages have no Solid 2 version yet
- `cn`: put `props.class` last, add new utilities like `text-*` to `~/lib/cn`, and write pixel sizes after a text colour as `text-[length:11px]` (`text-[11px]` counts as a colour there)
