import fs from "node:fs";
import path from "node:path";

import { type BrowserWindow, type Rectangle, screen } from "electron";

/** Remembers the window's size, position, maximized and fullscreen state across launches. */

const FILE_NAME = "window-state.json";

/** Windows has an invisible border around windows (about 7 px), so one at the edge of the screen starts outside of it. */
const MAX_BORDER = 10;

export interface WindowState {
  /**
   * In DIPs, from the last time the window was neither maximized nor fullscreen. The position is the whole window's and
   * the size its content's, like `BrowserWindow` takes them with `useContentSize`.
   */
  bounds?: Rectangle;
  maximized: boolean;
  fullscreen: boolean;
}

export function loadWindowState(dir: string): WindowState {
  try {
    const state = JSON.parse(fs.readFileSync(path.join(dir, FILE_NAME), "utf8")) as WindowState;
    // Drop a position that's no longer on any screen, e.g. after unplugging a monitor.
    const visible =
      state.bounds &&
      screen.getAllDisplays().some(({ workArea: area }) => {
        const { x, y } = state.bounds as Rectangle;
        return (
          x >= area.x - MAX_BORDER && x < area.x + area.width && y >= area.y - MAX_BORDER && y < area.y + area.height
        );
      });
    return { ...state, bounds: visible ? state.bounds : undefined };
  } catch {
    return { maximized: false, fullscreen: false };
  }
}

export function writeWindowState(dir: string, state: WindowState) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, FILE_NAME), JSON.stringify(state, null, 2));
  } catch {
    // Losing the window position isn't worth failing over.
  }
}

type SavedWindow = Pick<
  BrowserWindow,
  "isMaximized" | "isFullScreen" | "isMinimized" | "getBounds" | "getContentBounds"
>;

export function saveWindowState(dir: string, window: SavedWindow) {
  const maximized = window.isMaximized();
  const fullscreen = window.isFullScreen();
  // Keep the last normal bounds while maximized or fullscreen, so leaving those states
  // restores them.
  const { x, y } = window.getBounds();
  const bounds =
    maximized || fullscreen || window.isMinimized()
      ? loadWindowState(dir).bounds
      : { ...window.getContentBounds(), x, y };
  writeWindowState(dir, { bounds, maximized, fullscreen });
}
