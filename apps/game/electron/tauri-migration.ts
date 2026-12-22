import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { app, screen } from "electron";

import type { Logger } from "./logger";
import { type WindowState, writeWindowState } from "./window-state";

/**
 * One-time move of the Tauri version's data into this app's data directory: settings,
 * players, scores and the other stores, plus the window position. Afterwards what the Tauri
 * version left behind (logs, webview caches, and on Windows the install itself) is removed.
 * Remove this module once no Tauri installs are left.
 */

// The Tauri builds kept their data in directories named after their identifier.
const identifier = app.isPackaged ? "org.tuneperfect.game" : "localhost.tuneperfect.game";
const home = os.homedir();

/** Tauri's `app_data_dir` (stores) and `app_config_dir` (window state). */
function tauriDirectories(): { data: string; config: string } {
  if (process.platform === "linux") {
    return {
      data: path.join(process.env.XDG_DATA_HOME || path.join(home, ".local", "share"), identifier),
      config: path.join(process.env.XDG_CONFIG_HOME || path.join(home, ".config"), identifier),
    };
  }
  const dir = path.join(app.getPath("appData"), identifier);
  return { data: dir, config: dir };
}

/** Tauri saved the window in physical pixels; convert with the scale of the display it was on. */
function convertWindowState(file: string): WindowState | null {
  try {
    const all = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, Record<string, unknown>>;
    const main = all.main;
    if (!main) return null;
    const { x, y, width, height } = main;
    if (typeof x !== "number" || typeof y !== "number" || typeof width !== "number" || typeof height !== "number") {
      return null;
    }

    // Find the display whose area, in physical pixels, contains the saved position.
    for (const display of screen.getAllDisplays()) {
      const scale = display.scaleFactor;
      const { bounds } = display;
      const inside =
        x >= bounds.x * scale &&
        x < (bounds.x + bounds.width) * scale &&
        y >= bounds.y * scale &&
        y < (bounds.y + bounds.height) * scale;
      if (inside) {
        return {
          bounds: {
            x: Math.round(x / scale),
            y: Math.round(y / scale),
            width: Math.round(width / scale),
            height: Math.round(height / scale),
          },
          maximized: Boolean(main.maximized),
          fullscreen: Boolean(main.fullscreen),
        };
      }
    }
    return { maximized: Boolean(main.maximized), fullscreen: Boolean(main.fullscreen) };
  } catch {
    return null;
  }
}

/**
 * Moves the Tauri data into `target` if `target` doesn't have settings yet. The old
 * directories are only deleted once everything was copied.
 */
export function migrateFromTauri(target: string, logger: Logger) {
  const legacy = tauriDirectories();
  if (fs.existsSync(path.join(target, "settings.json")) || !fs.existsSync(path.join(legacy.data, "settings.json"))) {
    return;
  }

  try {
    fs.mkdirSync(target, { recursive: true });
    const windowState = convertWindowState(path.join(legacy.config, ".window-state.json"));
    if (windowState) writeWindowState(target, windowState);

    // The stores (settings.json, local.json, …, including backups). Dotfiles are Tauri's
    // own bookkeeping; `.window-state.json` was converted above. settings.json goes last:
    // its presence marks the move as done, so an interrupted move is retried.
    const stores = fs
      .readdirSync(legacy.data)
      .filter((file) => file.endsWith(".json") && !file.startsWith("."))
      .toSorted((a, b) => Number(a === "settings.json") - Number(b === "settings.json"));
    for (const file of stores) {
      // Renamed into place, so a crash never leaves half a file that looks like the finished one.
      const temp = path.join(target, `${file}.migrating`);
      fs.copyFileSync(path.join(legacy.data, file), temp);
      fs.renameSync(temp, path.join(target, file));
    }
  } catch (error) {
    logger.write("ERROR", "tuneperfect", `Moving the Tauri data failed, keeping it in place: ${String(error)}`);
    return;
  }

  logger.write("INFO", "tuneperfect", `Moved the data of the Tauri version from ${legacy.data} to ${target}`);
  for (const dir of new Set([legacy.data, legacy.config])) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch (error) {
      // Everything is copied: an old folder that stays (a file still in use) mustn't keep the game from starting.
      logger.write("WARN", "tuneperfect", `Removing ${dir} failed: ${String(error)}`);
    }
  }
}

/**
 * Directories only the Tauri version used, next to its data: its logs and the system
 * webview's caches and storage (nothing the game needs; its data lived in the stores).
 * On Linux both sit inside the data directory, which the move already deletes.
 */
function tauriLeftovers(): string[] {
  if (process.platform === "darwin") {
    const library = path.join(home, "Library");
    return [
      path.join(library, "Logs", identifier),
      path.join(library, "Caches", identifier),
      path.join(library, "WebKit", identifier),
      path.join(library, "HTTPStorages", identifier),
      path.join(library, "HTTPStorages", `${identifier}.binarycookies`),
    ];
  }
  if (process.platform === "win32") {
    // Logs and the WebView2 profile.
    return process.env.LOCALAPPDATA ? [path.join(process.env.LOCALAPPDATA, identifier)] : [];
  }
  return [path.join(process.env.XDG_CACHE_HOME || path.join(home, ".cache"), identifier)];
}

/**
 * Removes what the Tauri version left behind once its data is gone, so the only log and
 * data directories are this app's. Runs on every launch until nothing is left, which also
 * covers installs that moved before this existed; failures (e.g. files still in use) are
 * retried next time.
 */
export function cleanUpAfterTauri(logger: Logger) {
  if (fs.existsSync(path.join(tauriDirectories().data, "settings.json"))) return;

  for (const leftover of tauriLeftovers()) {
    if (!fs.existsSync(leftover)) continue;
    try {
      fs.rmSync(leftover, { recursive: true, force: true });
      logger.write("INFO", "tuneperfect", `Removed ${leftover}, left behind by the Tauri version`);
    } catch (error) {
      logger.write("WARN", "tuneperfect", `Removing ${leftover} failed: ${String(error)}`);
    }
  }

  if (process.platform === "win32" && app.isPackaged) uninstallTauri(logger);
}

/** Tauri's installer registered itself under the product name; this app's key is a GUID. */
const TAURI_UNINSTALL_KEY = String.raw`HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\Tune Perfect`;

/**
 * Silently uninstalls the Tauri version on Windows, where it was installed in another
 * directory. Its uninstaller keeps app data and only removes shortcuts that point at its own
 * executable, so this app's shortcuts stay. On macOS and Linux the Tauri app was replaced in
 * place.
 */
function uninstallTauri(logger: Logger) {
  execFile("reg", ["query", TAURI_UNINSTALL_KEY, "/v", "UninstallString"], (error, stdout) => {
    // No key: never installed, or already removed.
    if (error) return;
    const uninstaller = /UninstallString\s+REG_SZ\s+"?([^"\r\n]+?)"?\s*$/m.exec(stdout)?.[1];
    if (!uninstaller || !fs.existsSync(uninstaller)) return;
    if (path.dirname(uninstaller).toLowerCase() === path.dirname(process.execPath).toLowerCase()) return;

    logger.write("INFO", "tuneperfect", `Uninstalling the Tauri version (${uninstaller})`);
    spawn(uninstaller, ["/S"], { detached: true, stdio: "ignore" })
      .on("error", (spawnError) => {
        logger.write("WARN", "tuneperfect", `Uninstalling the Tauri version failed: ${String(spawnError)}`);
      })
      .unref();
  });
}
