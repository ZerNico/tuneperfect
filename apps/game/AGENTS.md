# Game — Agent Guide

## Package Identity

- **`@tuneperfect/game`** — Electron desktop karaoke game (SolidJS renderer + Rust native addon)
- **Frontend**: Solid 2, TanStack Router 2, TanStack Query 6, Tailwind CSS v4 + `cn` (`~/lib/cn`), ui-sdk toasts
- **Main process**: Electron (`electron/`), talks to the renderer over a typed oRPC contract on a MessagePort
- **Native**: Rust addon via napi-rs (`native/`) — audio I/O (cpal), pitch detection (dywapitchtrack), UltraStar song parsing, USDB
- Connects to API via oRPC, to companion app via WebRTC (host side)

## Setup & Run

```bash
bun run dev                        # Vite + Electron; on Rust changes rebuilds the addon, regenerates types.gen.ts, restarts Electron
bun run dev -- --songpath <dir>    # pass app arguments after `--`
bun run build                      # vite build + main-process bundle + release native build
bun run package -- --arch x64      # build + installers for this OS (release/); same script CI runs
bun run package:dir                # build + unpacked app only
bun run native:build               # build the Rust addon once (`dev` does this itself)
bun run native:types               # regenerate src/lib/native/types.gen.ts outside the dev loop
bun run typecheck                  # main process + renderer (run `native:build` once first)
bun run dev:vite                   # vite-only dev (no Electron shell)
```

Requires: Rust toolchain, `.env` (run `bun run tuneperfect setup` from the repository root); on Linux `libasound2-dev`

## Patterns & Conventions

### File organization

```
src/
├── assets/icons/         # Custom SVG icons (loaded via unplugin-icons)
├── components/           # Reusable UI components
│   ├── ui/               # Generic primitives (button, input, select, avatar)
│   ├── game/             # In-game components (pitch display, score, progress)
│   └── song-select/      # Song selection UI (scroller, grid, cards, search)
├── contexts/             # SolidJS contexts (game-client)
├── hooks/                # Custom hooks (navigation, text-input, wake-lock)
├── i18n/                 # Translation dictionaries (en.ts, de.ts)
├── lib/
│   ├── game/             # Core game logic (game, player, pitch rendering)
│   ├── ultrastar/        # UltraStar format parsing (notes, songs, medley)
│   ├── webrtc/           # WebRTC host connection logic
│   └── utils/            # Utility functions
├── routes/               # TanStack file-based routes: only `Route` + loader/beforeLoad
├── screens/              # The UI for each route, same path as its route file (default export)
├── stores/               # SolidJS reactive stores (settings, songs, lobby, round)
src/lib/native/           # oRPC contract, typed client, types generated from Rust (types.gen.ts)
src/lib/desktop.ts        # platform + app version, provided synchronously by the preload
electron/
├── main.ts               # App lifecycle, window, CSP, permissions
├── protocols/            # Custom schemes: app:// (renderer), media:// (song files, USDB samples), originOf()
├── youtube-embed/        # Loopback HTTP page hosting YouTube embeds (they need an http(s) parent)
├── rpc/                  # Contract implementation: native.ts (addon), platform.ts (stores, dialogs, window, updates)
├── updater.ts            # Tauri-style updater: minisign-verified download, per-OS install
├── store.ts              # JSON files in the app's data dir (settings.json, local.json, …), read/written whole
├── song-folders.ts       # Grants the configured song folders to the native side at startup
├── window-state.ts       # Window size/position/maximized/fullscreen
├── logger.ts             # Log file in the app's log dir
├── tauri-migration.ts    # One-time move of the Tauri version's data (remove once unused)
├── menu.ts               # Application menu (Tauri's; no reload/devtools when packaged)
└── preload.ts            # Hands the renderer's MessagePort to main
native/
├── src/
│   ├── napi_api.rs       # JavaScript-facing exports of the addon
│   ├── audio/            # Rust audio pipeline (device, input, output, recorder)
│   ├── commands/         # Songs, microphones, pitch
│   ├── ultrastar/        # UltraStar parser + filesystem scanner (Rust)
│   ├── usdb/             # USDB client
│   └── path_allowlist.rs # Granted song folders: gates parsing and media:// serving
scripts/                  # dev loop, main-process bundling, packaging
resources/icons/          # App icons for electron-builder
```

### Solid 2

Solid's own reference ships in `node_modules/solid-js/CHEATSHEET.md`; read it first. Run the game in dev and keep the
console free of Solid's `[CODE]` diagnostics (each links a repair guide).

- **Batching**: a new value is only readable after the flush. Work out the next state in locals and write once
  (USDB sync, party rules, list navigation all do)
- **Effects**: `createEffect(compute, apply)`; apply returns a cleanup or nothing, never a value. Effects don't compare:
  put a memo in front when only a real change should trigger
- **Writes**: never in component bodies, memos or computes; `onSettled` for setup (return the cleanup). Registries
  written while their owner goes away use `{ ownedWrite: true }`
- **Reads**: reactive reads in JSX, memos or effect computes. One-off captures (a round's players, a request's token)
  are deliberate: `untrack`, `snapshot` or `lobbyStore.lobbyNow()`
- **The round** is a plain `RoundSession` (`lib/game/round-session.ts`, per-player `player-session.ts`); `createGame` only adapts it to Solid. `finish()` resolves with the final result, the UI only draws
- **Playback**: plain modules in `lib/media/` (controller, audio graph, fades, video sync); `SongPlayer` only adapts them
- **Search** stays on the main thread: measured 6 ms per query (13 ms worst) and 0.2 s to index at 50k songs
- **Helpers**: `~/lib/presence` (exit animations), `@tuneperfect/solid/virtual` (element virtualizer), `~/lib/frame-loop`,
  `~/lib/utils/watch-state` (Solid state → stream for phones), `~/lib/audio/recorder` leases for native recording
- **Queries**: reading `query.data` while pending suspends; guard secondary data or give it its own `<Loading>`.
  Queries and mutations that must work offline use `networkMode: "always"`; local saves never go through Query

### SolidJS patterns

- ✅ **DO**: Use functional components — see `src/components/ui/button.tsx`
- ✅ **DO**: Use `cva` for component variants — see `src/components/ui/button.tsx`
- ✅ **DO**: Use store pattern for global state — see `src/stores/settings.tsx`
- ✅ **DO**: Persisted state goes through `createPersistentStore` (`src/lib/utils/store.ts`): a Solid store changed with draft setters inside domain methods (`settingsStore.saveMicrophone`, `localStore.addScore`), saved after every change once loaded; a file that can't be read is never overwritten
- ✅ **DO**: Keep party-mode rules pure (`src/lib/party/tic-tac-toe.ts`, `src/lib/party/versus/rounds.ts`, with tests); stores hold one immutable state and apply a rule per write
- ✅ **DO**: Validate store schemas with Valibot — see `src/stores/settings.tsx`
- ✅ **DO**: Use `~/` path alias for imports (maps to `src/`)
- ✅ **DO**: Create contexts with `createContext` + `useXyz` accessor — see `src/lib/game/game-context.tsx`
- ❌ **DON'T**: Use React patterns (useEffect, useState) — this is SolidJS

### Routing

- File-based routing via TanStack Router plugin
- Route tree auto-generated at `src/routeTree.gen.ts` — **never edit manually**
- Layout routes use underscore prefix: `_auth.tsx`, `_no-auth.tsx`
- Dynamic params use `$` prefix: `$id.tsx`, `$hash.tsx`, `$path.tsx`
- Route files stay thin: `Route`, loader/beforeLoad and what those need. The screen lives in `src/screens/<same path>.tsx` as a default-exported component (use `getRouteApi("/path")` for params/search/loader data — never import the route file from a screen). Why: with `autoCodeSplitting`, the router plugin makes the split component chunk import `Route` back from the route file; that cycle (plus the plugin's `hot.accept` alias that Vite doesn't detect) turns every route-file edit into a full page reload, while edits in screens/components hot-swap

### i18n

- Dictionaries in `src/i18n/en.ts` and `src/i18n/de.ts`
- Flat key structure: `{ "section.key": "value" }` via `@solid-primitives/i18n`
- Access via `t("section.key")` — see `src/lib/i18n.ts` (game) for setup

### Electron / Rust

- The renderer calls the main process only through `native` from `~/lib/native/client` (typed by `src/lib/native/contract.ts`); streams (song parsing, USDB sync, update install) are oRPC event iterators
- Adding a call: extend the contract, implement it in `electron/rpc/`, and if it needs Rust, export it from `native/src/napi_api.rs` (types in `native/index.d.ts` are generated by the napi build)
- `src/lib/native/types.gen.ts` is generated from the Rust types (`specta::Type` derives, registered in `native/src/typescript.rs`) — `bun run dev` keeps it current; without the dev loop run `bun run native:types`. CI fails if it's stale
- Rust `log` output and renderer `console.warn/error` go to the log file in Electron's logs dir (`~/Library/Logs/Tune Perfect/Tune Perfect.log` on macOS)
- Audio pipeline: `native/src/audio/` (cpal device → processor queue per mic; resampler only for mic playback)
- Pitch comes from the live stream `native.pitch.stream` (scoring and the scrolling view; the old per-beat `native.pitch.get` only remains for the dev scoring comparison, `localStorage["tp.compareScoring"]`, and goes once real-mic rounds agree): the analysis worker (`audio/worker.rs`) drains every mic each 10 ms, analyses 100 frames/s on the sample grid (`audio/analysis.rs`), times them with `SampleClock` (`audio/clock.rs`) and sends batches about every 18 ms. Renderer side: decode/subscribe in `src/lib/audio/pitch-stream.ts`, map audio-clock times with `DeliveryClock`, keep history in `PitchTimeline` (per mic, in song time: `src/lib/game/live-pitch.ts`). Each beat is scored by `ScoringSession` (`src/lib/game/scoring.ts`) with `beatPitch` once frames cover its end
- Dev playground: `bun run dev -- --playground` starts rounds straight from a song list; its "simulated singer" field (0–1 accuracy) sings without a mic. It's an in-memory switch the playground sets; the game shares the playground's origin and storage, so nothing stored may turn it on
- Never hold the `processors` lock while dropping the recorder: dropping it joins the analysis worker, which reads the processors
- UltraStar song format parsed in both Rust (`native/src/ultrastar/`) and TS (`src/lib/ultrastar/`)
- Song folders must be granted (dialog pick, `--songpath`, or saved settings at startup) before Rust parses them or `media://` serves them — see `native/src/path_allowlist.rs`. `electron/song-folders.ts` keeps which folders main knows and grants only those, again before every `songs.parse` (so a drive plugged in later can be read). A path written into the settings since startup isn't granted before the next start
- Library sync: the startup parse records a fingerprint per song folder (`native/src/commands/songs.rs`); `songs.rescan` re-parses only folders whose files changed and returns per-folder replacements (`SongDirGroup`, matched by each song's `songDir`). A changed folder is parsed once it looks the same in two rescans in a row (still copying otherwise). `songsStore` rescans on window focus, when the song select opens and every minute (`src/lib/ultrastar/rescan-scheduler.ts`); a screen that mustn't see the list rebuilt calls `onCleanup(songsStore.hold())` (the game screen does). Folders that are gone hide their songs until they're back, and folders that couldn't be loaded are tried again on every rescan
- Stream events cross the MessagePort as structured clones, plain results don't: a typed array in a plain result arrives as an object. Return binary data (packed notes) as a stream event, even a single one (`songs.rescan`)

### WebRTC (host side)

- Game acts as **host** in WebRTC connections (companion app is guest), using Chromium's `RTCPeerConnection`
- Connection logic: `src/lib/webrtc/host-connection.ts`
- oRPC-over-WebRTC router: `src/lib/webrtc/router.ts`
- Contracts defined in `@tuneperfect/webrtc` package
- Signaling and per-phone connections: `src/stores/webrtc.tsx`. Phones send the offer; each attempt has a `session` id that the game echoes, and a second offer with the same session is an ICE restart on the existing connection (see `packages/webrtc/AGENTS.md`)
- Released games must keep working with the deployed phone app and API: new signal or contract fields stay optional
- Phones controlling the game: `src/lib/remote`. A screen offers phone controls with `useRemoteSurface` (a panel per user plus its actions, see `remoteContract`); players with full control (lobby toggle) press the game's own buttons

### Input

- Keyboard, gamepad and phone presses all become navigation actions (`src/hooks/navigation.ts`)
- Listen with `useNavigation({ layer, actions: { back: onBack, left: { down, repeat } } })`: a map of the actions the screen handles, built from the current state (leave an action out rather than ignoring it in its handler). The map is what phones with full control are offered, so it must match what the screen really does
- Lists and grids: `createListNavigation` (moving and confirm), with extra `actions` merged in

## Key Files

| File                                | Purpose                                        |
| ----------------------------------- | ---------------------------------------------- |
| `src/main.tsx`                      | App entry — QueryClient, Router setup          |
| `src/routes/__root.tsx`             | Root route — wake lock, navigation, fullscreen |
| `src/stores/settings.tsx`           | Persistent settings store (Valibot-validated)  |
| `src/stores/songs.tsx`              | Song library state                             |
| `src/stores/lobby.tsx`              | Lobby/multiplayer state                        |
| `src/stores/round.tsx`              | Current game round state (scores, players)     |
| `src/lib/game/game.tsx`             | Core game loop (audio sync, scoring)           |
| `src/lib/game/pitch.tsx`            | Pitch detection + rendering                    |
| `src/lib/orpc.ts`                   | oRPC client setup (API connection)             |
| `src/lib/webrtc/host-connection.ts` | WebRTC host connection                         |
| `src/lib/native/contract.ts`        | Renderer ↔ main process contract               |
| `electron/main.ts`                  | Electron entry — window, protocol, security    |
| `electron/rpc/`                     | Contract implementation                        |
| `native/src/napi_api.rs`            | Native addon exports                           |
| `native/src/commands/songs.rs`      | Song scanning/loading                          |
| `native/src/audio/recorder.rs`      | Microphone recording pipeline                  |

## JIT Index Hints

```bash
rg -n "export default function\|export function" src/components/   # find components
rg -n "createRoute\|createFileRoute" src/routes/                   # find routes
rg -n "createPersistentStore\|createSignal" src/stores/            # find stores
rg -n "#\[napi\]" native/src/                                     # find native exports
rg -n "\.handler\(" electron/rpc/                                  # find contract implementations
rg -n "pub fn\|pub async fn" native/src/                           # find Rust public functions
rg -n "export const use" src/hooks/                                # find hooks
```

## Common Gotchas

- `src/routeTree.gen.ts` and `native/index.{cjs,d.ts}` are **auto-generated** — never edit them
- The game uses `VITE_API_URL` and `VITE_APP_URL` env vars (client-side, `VITE_` prefix required)
- Song files live on-disk, not fetched from the API — served to the renderer on `media://local/<encoded path>` by `electron/protocols/media.ts`, which only exists inside the app (no port other programs can reach)
- USDB samples play from `media://usdb-sample/<encoded upstream URL>` (`usdbSampleUrl()` in `src/lib/native/media.ts`); main streams them from the upstream host, https and public addresses only (`electron/protocols/usdb-sample.ts`), so the CSP never lists sample hosts
- Vitest runs Solid's browser build (`vitest.config.ts`), so effects and timers in hooks can be tested with `createRoot` + fake timers — see `src/hooks/preview-slots.test.ts`
- Whole rounds are tested through the real scoring with scripted singers: `createTestRound` in `src/test/round.ts` (songs in `src/test/songs.ts`, players in `src/test/players.ts`), see `src/lib/game/round-replay.test.ts`. A scoring change that alters a result shows up in its reference snapshot. Score screen logic is split for tests: `round-totals.ts` (pure), `save-results.ts` (saving, storage passed in), `round-results.ts` (Solid adapter)
- In the main process, compare origins with `originOf()` (`electron/protocols/schemes.ts`), never `URL#origin`: Node gives `app://` URLs the opaque origin `"null"`
- Settings/scores are JSON files in Electron's `userData` dir: `Tune Perfect` for releases, `Tune Perfect Dev` for development (the dev app is named that, so data, logs and the single-instance lock never overlap). Set `TUNEPERFECT_STORE_DIR` to use a copy
- On first launch the app moves the Tauri version's data (`org.tuneperfect.game`, or `localhost.tuneperfect.game` in dev) into its data dir — running a packaged build without `TUNEPERFECT_STORE_DIR` moves a real Tauri install's data
- Terminals inside Electron-based editors may export `ELECTRON_RUN_AS_NODE=1`; `scripts/dev.ts` strips it, but clear it when launching a packaged build by hand
- In-app updates only work in packaged builds with `TUNEPERFECT_UPDATE_ENDPOINT`/`TUNEPERFECT_UPDATE_PUBKEY` set at build time (CI does this)
- Audio processing happens in Rust — TS only handles UI rendering of pitch/score data
- The addon uses `packages/pitch/rust` directly through Cargo, not its WASM build. Keep the Rust inputs in `turbo.json` and the watchers in `scripts/dev.ts` in sync when adding path dependencies.
- The scanned library (`songsStore.songs()`) keeps every song's notes **packed** in `notes` (one binary buffer from the scan; format in `native/src/ultrastar/packed_notes.rs`, unpacked by `src/lib/ultrastar/packed-notes.ts`, change both together). `voices` is empty and `voiceCount` says how many there are; `withVoices(song)` (`src/lib/ultrastar/song-voices.ts`) unpacks them synchronously, and `startRound` does it for every round. As JSON objects, a big library's notes were a gigabyte and didn't fit in one IPC string
- The song select identifies local songs by `txtPath` (it stays the same when a song is edited, its hash doesn't), and the library search index is keyed the same way; scores, previews and phones use the hash
- The `~/` import alias resolves to `src/` — always prefer it over relative paths

## Pre-PR Checks

```bash
bun run lint apps/game && bun run format:check apps/game && cd apps/game && bun run build:vite
```

```bash
cd apps/game && bun run test && bunx tsc --noEmit -p electron/tsconfig.json
```

For Rust changes:

```bash
cd apps/game/native && cargo test
```
