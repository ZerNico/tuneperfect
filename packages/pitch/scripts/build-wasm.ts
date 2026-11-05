/**
 * Builds the phone's WebAssembly module from the Rust crate into `src/pitch.wasm` (not committed).
 * Turbo runs it before the app's dev and build. Needs Rust with the WebAssembly target:
 * `rustup target add wasm32-unknown-unknown`.
 */
import { copyFile } from "node:fs/promises";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const crate = join(root, "rust");

const build = Bun.spawnSync(
  ["cargo", "rustc", "--release", "--target", "wasm32-unknown-unknown", "--crate-type", "cdylib"],
  { cwd: crate, stdout: "inherit", stderr: "inherit" },
);
if (build.exitCode !== 0) {
  console.error("Building pitch.wasm failed. Is the target installed? rustup target add wasm32-unknown-unknown");
  process.exit(build.exitCode ?? 1);
}

await copyFile(
  join(crate, "target/wasm32-unknown-unknown/release/tuneperfect_pitch.wasm"),
  join(root, "src/pitch.wasm"),
);
console.log("Wrote src/pitch.wasm");
