import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { loadWindowState, saveWindowState } from "./window-state";

vi.mock("electron", () => ({
  screen: { getAllDisplays: () => [{ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }] },
}));

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "tp-window-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const TITLE_BAR = 32;
/** Placed like Electron does with `useContentSize`: the position is the frame's, the size the content's. */
const openWindow = (bounds: { x: number; y: number; width: number; height: number }) => ({
  isMaximized: () => false,
  isFullScreen: () => false,
  isMinimized: () => false,
  getBounds: () => ({ ...bounds, height: bounds.height + TITLE_BAR }),
  getContentBounds: () => ({ ...bounds, y: bounds.y + TITLE_BAR }),
});

it("opens in the same place every time", () => {
  const placed = { x: 150, y: 120, width: 900, height: 600 };
  saveWindowState(dir, openWindow(placed));
  saveWindowState(dir, openWindow(loadWindowState(dir).bounds!));
  expect(loadWindowState(dir).bounds).toEqual(placed);
});

it.each([
  ["at the left edge on Windows", { x: -7, y: 0 }, true],
  ["on a monitor that's gone", { x: -1200, y: 100 }, false],
  ["below the screen", { x: 100, y: 1200 }, false],
])("knows a window %s", (_, position, kept) => {
  const placed = { ...position, width: 960, height: 1000 };
  saveWindowState(dir, openWindow(placed));
  expect(loadWindowState(dir).bounds).toEqual(kept ? placed : undefined);
});
