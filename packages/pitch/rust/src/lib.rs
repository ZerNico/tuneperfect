//! Continuous pitch analysis, the same in the game (native, per microphone) and on phones
//! singing into the game (WebAssembly, see `wasm`).

mod analyzer;
#[cfg(target_arch = "wasm32")]
mod wasm;

pub use analyzer::{Analyzer, FRAME_RATE, Frame, WINDOW};
