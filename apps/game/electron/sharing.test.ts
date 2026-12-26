import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { createCounts } from "./counts";
import { createSharing } from "./sharing";
import { JsonStores } from "./store";

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "tp-sharing-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
const settings = (general: object) => fs.writeFileSync(path.join(dir, "settings.json"), JSON.stringify({ general }));

it("never reads the settings before the ones of the Tauri version are there", async () => {
  const stores = new JsonStores(dir);
  let isReady = () => {};
  const ready = new Promise<void>((resolve) => {
    isReady = resolve;
  });
  const send = vi.fn(async () => {});
  const counts = createCounts({ version: "0.8.0", sharing: createSharing(stores, ready), send });

  void counts.count("game.start", "all");
  await settle();
  settings({ language: "de", shareReports: true });
  isReady();
  await settle();

  expect(await stores.read("settings.json")).toEqual({ general: { language: "de", shareReports: true } });
  await counts.flush();
  expect(send).toHaveBeenCalledTimes(1);
});

it("knows a yes, a no, no answer and offline mode", async () => {
  const sharing = () => createSharing(new JsonStores(dir), Promise.resolve())();
  expect(await sharing()).toBeUndefined();
  settings({ language: "en" });
  expect(await sharing()).toBeUndefined();
  settings({ shareReports: false });
  expect(await sharing()).toBe(false);
  settings({ shareReports: true });
  expect(await sharing()).toBe(true);
  settings({ shareReports: true, forceOfflineMode: true });
  expect(await sharing()).toBe(false);
});
