import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const electron = vi.hoisted(() => ({ appData: "" }));
vi.mock("electron", () => ({
  app: { isPackaged: true, getPath: () => electron.appData },
  screen: {
    getAllDisplays: () => [
      { scaleFactor: 2, bounds: { x: 0, y: 0, width: 1000, height: 800 } },
      { scaleFactor: 1, bounds: { x: 2000, y: 0, width: 1920, height: 1080 } },
    ],
  },
}));

let home: string;
/** Where the Tauri version kept its data, and where this app keeps it. */
let legacy: string;
let target: string;
const log: string[] = [];
const logger = { write: (level: string, _target: string, message: string) => log.push(`${level} ${message}`) } as never;

const write = (dir: string, files: Record<string, unknown>) => {
  fs.mkdirSync(dir, { recursive: true });
  for (const [file, data] of Object.entries(files)) fs.writeFileSync(path.join(dir, file), JSON.stringify(data));
};
const read = (file: string) => JSON.parse(fs.readFileSync(path.join(target, file), "utf8")) as unknown;

/** The module as a new start of the app loads it. */
async function launch() {
  vi.resetModules();
  const { migrateFromTauri, cleanUpAfterTauri } = await import("./tauri-migration");
  migrateFromTauri(target, logger);
  cleanUpAfterTauri(logger);
}

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "tp-migration-"));
  electron.appData = path.join(home, "Library", "Application Support");
  legacy = path.join(electron.appData, "org.tuneperfect.game");
  target = path.join(electron.appData, "Tune Perfect");
  log.length = 0;
  vi.spyOn(process, "platform", "get").mockReturnValue("darwin");
  vi.spyOn(os, "homedir").mockReturnValue(home);
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(home, { recursive: true, force: true });
});

describe("moving the Tauri version's data", () => {
  const stores = { "settings.json": { a: 1 }, "local.json": { players: ["Nina"] }, "settings_backup_1.json": { a: 0 } };

  it("moves every store and the window, then removes what Tauri left", async () => {
    write(legacy, stores);
    write(legacy, { ".window-state.json": { main: { x: 200, y: 100, width: 1600, height: 900, maximized: true } } });
    const caches = path.join(home, "Library", "Caches", "org.tuneperfect.game");
    write(caches, { "cache.json": {} });

    await launch();

    for (const [file, data] of Object.entries(stores)) expect(read(file)).toEqual(data);
    // Physical pixels on a 2x display.
    expect(read("window-state.json")).toMatchObject({
      bounds: { x: 100, y: 50, width: 800, height: 450 },
      maximized: true,
    });
    expect(fs.existsSync(legacy)).toBe(false);
    expect(fs.existsSync(caches)).toBe(false);
  });

  it("leaves both alone when this app already has settings", async () => {
    write(legacy, stores);
    write(target, { "settings.json": { mine: true } });
    await launch();
    expect(read("settings.json")).toEqual({ mine: true });
    expect(fs.existsSync(path.join(legacy, "local.json"))).toBe(true);
  });

  it("does nothing on a fresh install", async () => {
    await launch();
    expect(fs.existsSync(target)).toBe(false);
  });

  // The app dies while this file is copied, with half of it written.
  it.each(["local.json", "settings.json"])("moves everything on the next start after a crash at %s", async (at) => {
    write(legacy, stores);
    const copy = fs.copyFileSync;
    vi.spyOn(fs, "copyFileSync").mockImplementation((from, to) => {
      if (path.basename(String(from)) !== at) return copy(from, to);
      fs.writeFileSync(to, "{ half");
      throw new Error("crash");
    });
    await launch();
    expect(fs.existsSync(path.join(legacy, "settings.json"))).toBe(true);
    // Its presence would mark the move as done.
    expect(fs.existsSync(path.join(target, "settings.json"))).toBe(false);

    vi.mocked(fs.copyFileSync).mockRestore();
    await launch();
    for (const [file, data] of Object.entries(stores)) expect(read(file)).toEqual(data);
    expect(fs.existsSync(legacy)).toBe(false);
  });

  it("still starts when the old folder can't be removed", async () => {
    write(legacy, stores);
    vi.spyOn(fs, "rmSync").mockImplementation(() => {
      throw new Error("EBUSY");
    });
    await launch();
    vi.mocked(fs.rmSync).mockRestore();
    expect(read("local.json")).toEqual(stores["local.json"]);
    expect(log.some((line) => line.startsWith("WARN") && line.includes("EBUSY"))).toBe(true);
  });

  it("moves the data even when the window position is unreadable", async () => {
    write(legacy, stores);
    fs.writeFileSync(path.join(legacy, ".window-state.json"), "{ not json");
    await launch();
    expect(read("local.json")).toEqual(stores["local.json"]);
    expect(fs.existsSync(path.join(target, "window-state.json"))).toBe(false);
  });
});
