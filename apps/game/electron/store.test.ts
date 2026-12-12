import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { JsonStores } from "./store";

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "tp-store-"));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const readFile = (file: string) => JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));

describe("json stores", () => {
  it("reads a missing file as null", async () => {
    expect(await new JsonStores(dir).read("settings.json")).toBeNull();
  });

  it("moves a broken file aside instead of losing it", async () => {
    fs.writeFileSync(path.join(dir, "local.json"), "{ not json");
    expect(await new JsonStores(dir).read("local.json")).toBeNull();
    const aside = fs.readdirSync(dir).find((file) => file.startsWith("local_unreadable_"));
    expect(aside && fs.readFileSync(path.join(dir, aside), "utf8")).toBe("{ not json");
    expect(fs.existsSync(path.join(dir, "local.json"))).toBe(false);
  });

  it("fails on a file it can't read", async () => {
    // A directory where the file should be: reading fails with something else than "missing".
    fs.mkdirSync(path.join(dir, "settings.json"));
    await expect(new JsonStores(dir).read("settings.json")).rejects.toThrow();
  });

  it("writes a backup right away and reports when it can't", async () => {
    const stores = new JsonStores(dir);
    await stores.writeNow("local_backup_1.json", { scores: [1] });
    expect(readFile("local_backup_1.json")).toEqual({ scores: [1] });

    // A directory where the file should be: the rename fails.
    fs.mkdirSync(path.join(dir, "local_backup_2.json"));
    await expect(stores.writeNow("local_backup_2.json", { scores: [2] })).rejects.toThrow();
  });

  it("flushes the latest version after writes that are still running", async () => {
    const stores = new JsonStores(dir);
    stores.write("settings.json", { version: 1 });
    await new Promise((resolve) => setTimeout(resolve, 150));
    // The first write may still be running; a newer version comes in.
    stores.write("settings.json", { version: 2 });
    await stores.flush();
    expect(readFile("settings.json")).toEqual({ version: 2 });
  });

  it("doesn't let a running write replace what the sync flush wrote", async () => {
    const stores = new JsonStores(dir);
    stores.write("settings.json", { version: 1 });
    // Starts writing version 1 (not awaited). Not a timer race: one that is already renaming can't be stopped.
    const running = stores.flush();
    stores.write("settings.json", { version: 2 });
    stores.flushSync();
    await running;
    await stores.flush();
    expect(readFile("settings.json")).toEqual({ version: 2 });
    expect(fs.readdirSync(dir).filter((file) => file.endsWith(".tmp"))).toEqual([]);
  });

  it("sync flush also writes a version an async write is still busy with", async () => {
    const stores = new JsonStores(dir);
    stores.write("local.json", { version: 1 });
    // The delayed write has started (no timer pending anymore) but may not have landed yet.
    await new Promise((resolve) => setTimeout(resolve, 105));
    stores.flushSync();
    expect(readFile("local.json")).toEqual({ version: 1 });
    // Writes after closing never reach the disk.
    stores.write("local.json", { version: 2 });
    await stores.flush();
    expect(readFile("local.json")).toEqual({ version: 1 });
    expect(fs.readdirSync(dir).filter((file) => file.endsWith(".tmp"))).toEqual([]);
  });
});
