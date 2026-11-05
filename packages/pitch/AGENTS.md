# Pitch Package — Agent Guide

- **`@tuneperfect/pitch`**: the game's continuous pitch analysis, shared by the game (native, per mic) and phones singing into the game (WebAssembly in an AudioWorklet)
- `rust/`: the `tuneperfect_pitch` crate (`Analyzer`: a frame every 10 ms with Hz and level). `apps/game/native` uses it as a path dependency; `rust/src/wasm.rs` is the phone's plain C ABI (no wasm-bindgen)
- `src/pitch.wasm` is **built, not committed**: `bun run build` here (`cargo rustc` to `wasm32-unknown-unknown`; needs `rustup target add wasm32-unknown-unknown`). Turbo builds it before the app's `dev` and `build` (`apps/app/turbo.json`, `packages/pitch/turbo.json`), and the app's Dockerfile installs Rust for it
- `src/analyzer.ts`: `PitchAnalyzer` over the module. `src/worklet.ts`: the AudioWorklet (bundle it on its own, Vite `?worker&url`). `src/capture.ts`: `startPitchCapture` (mic stream → frames on `performance.now()` time) and the raw-mic constraints
- Tests: `bun run test` (builds the module first via turbo, or `bun run build && bun test`) and `cargo test` in `rust/`
