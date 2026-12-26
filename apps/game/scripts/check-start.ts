/**
 * Starts a packaged game on Linux and waits for its first screen, so a build that can't start is never released:
 *   bun scripts/check-start.ts <executable> [arguments for the game]
 * Uses empty data folders and leaves the ones of an installed game alone. Needs a display, e.g. from xvfb-run.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const [executable, ...gameArgs] = process.argv.slice(2);
if (!executable) throw new Error("Usage: bun scripts/check-start.ts <executable> [arguments for the game]");

// The game moves the data of a Tauri install into its own folder, which is deleted here at the end. Only Linux takes all
// the places it looks in from the environment.
if (process.platform !== "linux")
  throw new Error("This would touch the data of an installed game: only run it on Linux.");

const TIMEOUT_MS = 90_000;
/** The main menu, or the offer to play offline when the server can't be reached. New players start in English. */
const FIRST_SCREEN = /Settings|Play Offline/;

const home = fs.mkdtempSync(path.join(os.tmpdir(), "tp-start-"));
const port = 9333;

const game = spawn(path.resolve(executable), [`--remote-debugging-port=${port}`, ...gameArgs], {
  // Its own process group, to end the processes it starts as well.
  detached: true,
  // Unpacking an AppImage lists every file on stdout.
  stdio: ["ignore", "ignore", "pipe"],
  env: {
    ...process.env,
    HOME: home,
    XDG_CONFIG_HOME: path.join(home, "config"),
    XDG_DATA_HOME: path.join(home, "data"),
    XDG_CACHE_HOME: path.join(home, "cache"),
    TUNEPERFECT_STORE_DIR: path.join(home, "store"),
    // CI machines have no FUSE to mount an AppImage.
    APPIMAGE_EXTRACT_AND_RUN: "1",
  },
});
let output = "";
game.stderr.on("data", (chunk: Buffer) => (output += chunk.toString()));
const state: { ended?: string } = {};
game.on("error", (error) => (state.ended = error.message));
game.on("exit", (code, signal) => (state.ended = `it ended with ${signal ?? `code ${code}`}`));

async function pageText(): Promise<string> {
  const response = await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(5000) });
  const pages = (await response.json()) as { type: string; webSocketDebuggerUrl: string }[];
  const page = pages.find((entry) => entry.type === "page");
  if (!page) return "";

  const socket = new WebSocket(page.webSocketDebuggerUrl);
  try {
    return await new Promise<string>((resolve, reject) => {
      setTimeout(() => reject(new Error("The page doesn't answer")), 5000);
      socket.onerror = () => reject(new Error("Couldn't connect to the page"));
      socket.onopen = () =>
        socket.send(
          JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression: "document.body.innerText" } }),
        );
      socket.onmessage = (event) => {
        const message = JSON.parse(String(event.data)) as { id?: number; result?: { result?: { value?: string } } };
        if (message.id === 1) resolve(message.result?.result?.value ?? "");
      };
    });
  } finally {
    socket.close();
  }
}

let text = "";
const deadline = Date.now() + TIMEOUT_MS;
while (!state.ended && !FIRST_SCREEN.test(text) && Date.now() < deadline) {
  await new Promise((resolve) => setTimeout(resolve, 500));
  // Not listening yet, or still loading.
  text = await pageText().catch(() => text);
}

const started = FIRST_SCREEN.test(text);
if (started) {
  console.log("The game started and shows its first screen.");
} else {
  console.error(`The game didn't get to its first screen: ${state.ended ?? `nothing after ${TIMEOUT_MS / 1000} s`}`);
  console.error(`On the screen: ${text || "nothing"}\n\n${output}`);
}

try {
  if (game.pid) process.kill(-game.pid, "SIGKILL");
} catch {
  // Already gone.
}
fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
process.exit(started ? 0 : 1);
