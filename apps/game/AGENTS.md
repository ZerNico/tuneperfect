# Game: Agent Guide

The desktop game. Three parts that only talk through typed contracts:

- `src/`: the interface (Solid 2) and the game's rules
- `electron/`: the main process (window, files, updates, media)
- `native/`: a Rust addon (microphones, pitch, song files, USDB)

It uses the API over oRPC and serves phones over WebRTC.

## Commands

```bash
bun run dev                        # Vite and Electron, rebuilds the addon and its types on Rust changes
bun run dev -- --songpath <dir>    # app arguments go after `--`
bun run dev -- --playground        # rounds straight from a song list, with a simulated singer instead of a mic
bun run test                       # Vitest, for src/ and electron/
bun run native:build               # the addon, without the dev loop
bun run native:types               # types.gen.ts, without the dev loop. CI fails when it's stale
bun run package:dir                # the packaged app without installers (`package` for installers)
```

Needs Rust and `.env`, on Linux also `libasound2-dev`, and `libcups2t64` for packaging.

- Development has its own data folder, logs and instance lock (`Tune Perfect Dev`). `TUNEPERFECT_STORE_DIR` points the app at a copy
- **Launching a packaged build by hand moves the data of a real Tauri install** unless `TUNEPERFECT_STORE_DIR` is set. Also clear `ELECTRON_RUN_AS_NODE`, which editor terminals may export
- Rust logs and the interface's warnings end up in Electron's log folder (`~/Library/Logs/Tune Perfect/` on macOS)

## Interface

- **Input**: keyboard, gamepad and phones all become the same actions. Handle them with `useNavigation({ layer, actions })`. The actions are also what phones with full control are offered, so leave out what doesn't work right now instead of ignoring it. Lists and grids use `createListNavigation`
- **Everything must work without a mouse**, and key hints stay visible
- **Screens** read params with `getRouteApi("/path")` and never import their route file: that would turn every edit into a full reload
- **Saved state** goes through `createPersistentStore`, changed by methods like `settingsStore.saveMicrophone`. A file that can't be read is never overwritten
- **Party rules** are pure functions with tests (`src/lib/party/`). Stores hold one immutable state and apply one rule per write
- **Offline**: queries and mutations that must work without internet set `networkMode: "always"`. Local saves never go through Query. Guard secondary data with `queryDataOr`, or it holds the whole screen
- **Solid**: registries that screens sign up to need `{ ownedWrite: true }`, because they're written while a screen goes away
- **Search** stays on the main thread: 6 ms per query at 50,000 songs
- Before writing a helper, look at `~/lib/presence` (exit animations), `~/lib/frame-loop`, `~/lib/utils/watch-state` (state as a stream for phones) and `@tuneperfect/solid/virtual`

## Rounds and scoring

- A round is a plain `RoundSession` (`src/lib/game/round-session.ts`). `createGame` only adapts it to Solid, components only draw
- Rust analyses every microphone at 100 frames per second and streams them with `pitch.stream`. The renderer places the frames in song time (`DeliveryClock`, `PitchTimeline`), and `ScoringSession` scores a beat once frames cover its end
- `pitch.get` is the old way. It only remains for the comparison behind `localStorage["tp.compareScoring"]`
- Playback is plain code in `src/lib/media/`, `SongPlayer` only adapts it
- Test whole rounds with `createTestRound` (`src/test/round.ts`) and scripted singers. A change in scoring shows up in the snapshot of `round-replay.test.ts`: only accept it when it's intended
- The simulated singer is an in-memory switch. The game shares its storage with the playground, so nothing stored may turn it on

## Microphones

- A missing microphone never stops a round. `native/src/audio/supervisor.rs` notices one that drops out and gets it back without touching the others. `recording.missing` says which are gone, `watchMissingMics` shows it
- Take the recorder through `~/lib/audio/recorder`: its leases keep one screen's teardown from stopping the next one's recording
- Audio callbacks never lock or allocate
- Never hold the `processors` lock while dropping the recorder: that joins the analysis thread, which reads them
- The analysis itself is in `packages/pitch/rust`, shared with phones. When adding a path dependency like it, also add it to `turbo.json` and the watchers in `scripts/dev.ts`

## Songs

- A folder must be granted before Rust reads it or `media://` serves from it: picked in the dialog, given with `--songpath`, or in the settings at startup (`electron/song-folders.ts`, `path_allowlist.rs`)
- A bad optional tag doesn't cost the song. Songs that can't be read are listed in the settings with the parser's error, so that must read well on screen
- Scores are keyed by a song's hash, made from its notes, title and artist. **Changing how it's computed loses everyone's scores.** `native/fixtures/songs` pins the hashes of odd files (old encodings, spacing, duets): add one for every new kind of file the parser learns to read. The library and its search identify local songs by `txtPath` instead, which survives edits
- Notes stay packed in one binary buffer, as JSON a big library doesn't fit in a message. `withVoices(song)` unpacks one song. The format is in `packed_notes.rs` and `packed-notes.ts`, change both together
- `songs.rescan` only parses folders that changed, once they look the same twice in a row (they may still be copying). A screen that mustn't see the list change calls `onCleanup(songsStore.hold())`
- Folders that are gone, like an unplugged drive, hide their songs until they're back

## Main process and addon

- The renderer only reaches the main process through `native` (`~/lib/native/client`). To add a call: extend `src/lib/native/contract.ts`, implement it in `electron/rpc/`, and export it from `native/src/napi_api.rs` if it needs Rust
- Types shared with Rust derive `specta::Type` and are registered in `native/src/typescript.rs`. Never edit `types.gen.ts` or `native/index.*`
- **Return binary data as a stream event, even a single one.** Plain results travel as JSON, where a typed array arrives as an object
- Compare origins with `originOf()` in the main process: Node reports `app://` origins as `"null"`
- Song files and USDB samples come from `media://`, which only exists inside the app. Samples are user content: https and public addresses only (`electron/protocols/usdb-sample.ts`)
- YouTube runs in a page on localhost (`electron/youtube-embed/`), because it only plays inside an http page
- A failed update or Tauri move must leave the installed app and the player's data as they were. `updater.test.ts` and `tauri-migration.test.ts` break each step on purpose
- Updates are verified with minisign and only work in packaged builds that got their endpoint and key at build time

## Error reports and counts

- `report(code, error)` (`~/lib/report`) next to the `console.error` where an error is caught. Codes are in `packages/telemetry`, and released ones stay
- `count(event, value)` (`~/lib/report`) says that something happened. The list is in `packages/telemetry`, what a song and a start count in `~/lib/usage`. Count an outcome once per song or start, not per try, so one bad evening doesn't look like a trend
- `electron/error-reports.ts` and `electron/counts.ts` are the only way out: they ask the settings (`shareReports`) and send without the lobby token. Never send anything about a player from somewhere else
- Vite's source maps are packaged and only read by the main process, so reports name the original files
- The crash reporter only writes dumps. One that's left at the next start becomes `game.crashed`, then it's deleted

## Phones

- The game is the host: `src/stores/webrtc.tsx` handles signaling and connections, `src/lib/webrtc/router.ts` answers calls. How it fits together is in `packages/webrtc/AGENTS.md`
- Never trust what a phone sends: check membership and control on every action (`src/lib/remote/access.ts`), and answer with a reason when its view was outdated
- A screen offers controls on phones with `useRemoteSurface`
