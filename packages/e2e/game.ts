import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import { _electron, expect, test as base, type Page } from "@playwright/test";

export const title = "Evening Rehearsal";

/** Collects Solid's development diagnostics (`[SOME_CODE] …`) from now on. Each one is a mistake in reactive code. */
export function solidDiagnostics(page: Page) {
  const diagnostics: string[] = [];
  page.on("console", (message) => {
    if (/^\[[A-Z]+(_[A-Z]+)+\]/.test(message.text())) diagnostics.push(message.text());
  });
  return diagnostics;
}

/** A short silent PCM track. Pitch input comes from the playground, never the sound card. */
async function writeSong(dir: string) {
  await mkdir(dir);
  const sampleRate = 16_000;
  const bytes = 7 * sampleRate * 2;
  const wav = Buffer.alloc(44 + bytes);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + bytes, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(sampleRate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(bytes, 40);
  await writeFile(join(dir, "song.wav"), wav);
  await writeFile(
    join(dir, "song.txt"),
    `#TITLE:${title}
#ARTIST:Studio Test
#BPM:60
#GAP:1000
#MP3:song.wav
: 0 4 0 One
: 4 4 2  two
- 9
: 10 4 4 Three
* 14 4 5  four
E
`,
  );
}

export const test = base.extend<{ game: Page; mode: "online" | "offline" | "playground" | "settings" | "unasked" }>({
  mode: ["online", { option: true }],
  game: async ({ mode }, use, info) => {
    const dir = await mkdtemp(join(process.env.E2E_DIR!, "game-"));
    const songs = join(dir, "songs");
    await writeSong(songs);
    // An existing settings file also prevents first-run migration from a developer's old Tauri profile.
    const offline = mode === "offline" || mode === "settings";
    await writeFile(
      join(dir, "settings.json"),
      JSON.stringify({
        general: { forceOfflineMode: offline, language: "en", ...(mode !== "unasked" && { shareReports: false }) },
        microphones: offline ? [{ kind: "wired", name: "Test input" }] : [],
      }),
    );
    if (offline) {
      const player = { id: crypto.randomUUID(), username: "Rehearsal Singer", type: "local" };
      await writeFile(join(dir, "local.json"), JSON.stringify({ version: "1.1.0", players: [player], scores: {} }));
      await writeFile(
        join(dir, "lobby.json"),
        JSON.stringify({ version: "1.0.0", data: null, localPlayerIds: [player.id] }),
      );
    }
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const app = await _electron.launch({
      cwd: resolve("../../apps/game"),
      args: [
        join(process.env.E2E_DIR!, "desktop"),
        `--user-data-dir=${dir}`,
        "--songpath",
        songs,
        "--mute-audio",
        "--lang=en-US",
      ],
      env: {
        ...env,
        HOME: dir,
        XDG_DATA_HOME: dir,
        XDG_CACHE_HOME: dir,
        XDG_CONFIG_HOME: dir,
        LOCALAPPDATA: dir,
        TUNEPERFECT_STORE_DIR: dir,
        TUNEPERFECT_DEV_SERVER_URL: `http://localhost:1420/${mode === "playground" ? "playground.html" : ""}`,
      },
    });
    try {
      const window = await app.firstWindow();
      window.on("pageerror", (error) => console.error("Game:", error.message));
      const diagnostics = solidDiagnostics(window);
      if (mode === "settings") {
        // Stub only the OS picker. The Electron handler still reads the files and Chromium decodes them.
        const invalid = join(dir, "broken.png");
        const valid = join(dir, "avatar.png");
        await writeFile(invalid, "not an image");
        const png = await window.evaluate(() => document.createElement("canvas").toDataURL().split(",")[1]!);
        await writeFile(valid, Buffer.from(png, "base64"));
        await app.evaluate(
          ({ dialog }, files) => {
            dialog.showOpenDialog = async () => ({ canceled: false, filePaths: files.splice(0, 1) });
          },
          [invalid, valid],
        );
      }
      await use(window);
      if (info.status !== info.expectedStatus && !window.isClosed()) {
        console.error("Game at failure:", await window.locator("body").innerText({ timeout: 1000 }));
      }
      // Last: a failed journey's screen says more than the diagnostics.
      expect(diagnostics).toEqual([]);
    } finally {
      await app.close();
    }
  },
});
