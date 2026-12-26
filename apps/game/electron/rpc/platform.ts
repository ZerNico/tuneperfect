import fsp from "node:fs/promises";
import path from "node:path";

import { app, dialog } from "electron";

import type { UpdateInstallEvent } from "../../src/lib/native/contract";
import { sanitizeFileName } from "../../src/lib/playlists/formats";
import type { Counts } from "../counts";
import { clearCrashDumps } from "../crashes";
import type { ErrorReports } from "../error-reports";
import type { SongFolders } from "../song-folders";
import type { JsonStores } from "../store";
import type { createUpdateOutcome } from "../update-outcome";
import { checkForUpdate, installUpdate } from "../updater";
import { os, stream } from "./base";

export interface PlatformDependencies {
  stores: JsonStores;
  songPaths: string[] | null;
  songFolders: SongFolders;
  youtubePlayerUrl: string | null;
  log: (level: "warn" | "error", message: string) => void;
  reports: ErrorReports;
  counts: Counts;
  updateOutcome: ReturnType<typeof createUpdateOutcome>;
}

const IMAGE_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

const PLAYLIST_FILTERS = {
  save: [
    { name: "UltraStar Deluxe playlist", extensions: ["upl"] },
    { name: "M3U8 playlist", extensions: ["m3u8"] },
  ],
  open: [{ name: "Playlists", extensions: ["upl", "m3u", "m3u8"] }],
};
/** Playlists are a few kilobytes. Anything this big isn't one. */
const PLAYLIST_MAX_BYTES = 10 * 1024 * 1024;

/** App and OS services: stores, dialogs, the window, updates, the YouTube embed host. */
export function platformProcedures({
  stores,
  songPaths,
  songFolders,
  youtubePlayerUrl,
  log,
  reports,
  counts,
  updateOutcome,
}: PlatformDependencies) {
  // The one path the renderer may write to: what the user just picked in the save dialog.
  let savePath: string | undefined;
  let updateFailed = false;
  return {
    store: {
      read: os.store.read.handler(({ input }) => stores.read(input.file)),
      write: os.store.write.handler(({ input }) => {
        stores.write(input.file, input.data);
        // The player may just have agreed to share errors.
        if (input.file !== "settings.json") return;
        void reports.flush();
        void counts.flush();
      }),
      writeNow: os.store.writeNow.handler(({ input }) => stores.writeNow(input.file, input.data)),
    },
    dialog: {
      pickFolder: os.dialog.pickFolder.handler(async ({ context }) => {
        const options: Electron.OpenDialogOptions = { properties: ["openDirectory"] };
        const result = context.window
          ? await dialog.showOpenDialog(context.window, options)
          : await dialog.showOpenDialog(options);
        const folder = result.canceled ? undefined : result.filePaths[0];
        if (!folder || !songFolders.pick(folder)) return null;
        return folder;
      }),
      pickImage: os.dialog.pickImage.handler(async ({ context }) => {
        const options: Electron.OpenDialogOptions = {
          properties: ["openFile"],
          filters: [{ name: "Images", extensions: Object.keys(IMAGE_TYPES).map((ext) => ext.slice(1)) }],
        };
        const result = context.window
          ? await dialog.showOpenDialog(context.window, options)
          : await dialog.showOpenDialog(options);
        const file = result.canceled ? undefined : result.filePaths[0];
        const type = file && IMAGE_TYPES[path.extname(file).toLowerCase()];
        if (!file || !type) return null;
        return `data:${type};base64,${(await fsp.readFile(file)).toString("base64")}`;
      }),
      savePlaylist: os.dialog.savePlaylist.handler(async ({ input, context }) => {
        savePath = undefined;
        const options: Electron.SaveDialogOptions = {
          defaultPath: path.join(app.getPath("documents"), `${sanitizeFileName(input.name)}.upl`),
          filters: PLAYLIST_FILTERS.save,
          properties: ["showOverwriteConfirmation", "createDirectory"],
        };
        const result = context.window
          ? await dialog.showSaveDialog(context.window, options)
          : await dialog.showSaveDialog(options);
        savePath = result.canceled ? undefined : result.filePath || undefined;
        return savePath ?? null;
      }),
      writeSaved: os.dialog.writeSaved.handler(async ({ input }) => {
        if (!savePath || input.path !== savePath)
          throw new Error("Only the file picked in the save dialog can be written");
        savePath = undefined;
        await fsp.writeFile(input.path, input.contents, "utf8");
      }),
      openPlaylist: os.dialog.openPlaylist.handler(async ({ context }) => {
        const options: Electron.OpenDialogOptions = { properties: ["openFile"], filters: PLAYLIST_FILTERS.open };
        const result = context.window
          ? await dialog.showOpenDialog(context.window, options)
          : await dialog.showOpenDialog(options);
        const file = result.canceled ? undefined : result.filePaths[0];
        if (!file) return null;
        const stat = await fsp.stat(file);
        // A pipe or device would never finish reading.
        if (!stat.isFile() || stat.size > PLAYLIST_MAX_BYTES) throw new Error("Not a readable playlist file");
        return { path: file, data: (await fsp.readFile(file)).toString("base64") };
      }),
    },
    window: {
      toggleFullscreen: os.window.toggleFullscreen.handler(({ context }) => {
        context.window?.setFullScreen(!context.window.isFullScreen());
      }),
    },
    updates: {
      check: os.updates.check.handler(async () => {
        const update = await checkForUpdate();
        return update ? { version: update.version } : null;
      }),
      install: os.updates.install.handler(() =>
        stream<UpdateInstallEvent, void>(async (emit) => {
          try {
            // The restart exits without the normal quit, so the stores are saved before it.
            await installUpdate(
              (progress) => emit({ type: "progress", ...progress }),
              async () => {
                await stores.flush();
                await counts.flushBeforeQuit();
                clearCrashDumps();
              },
              (version) => updateOutcome.expect(version),
            );
          } catch (error) {
            updateOutcome.forget();
            // Trying again and again is still one update that didn't work.
            if (!updateFailed) void counts.count("updates.install", "failed");
            updateFailed = true;
            throw error;
          }
        }),
      ),
    },
    youtube: {
      playerUrl: os.youtube.playerUrl.handler(() => youtubePlayerUrl),
    },
    app: {
      songPaths: os.app.songPaths.handler(() => songPaths),
      // Quit normally so pending store writes are flushed and recording stops first.
      exit: os.app.exit.handler(() => {
        app.quit();
      }),
      log: os.app.log.handler(({ input }) => log(input.level, input.message)),
    },
    reports: {
      count: os.reports.count.handler(({ input }) => counts.count(...input)),
      add: os.reports.add.handler(({ input }) => reports.report(input)),
      preview: os.reports.preview.handler(({ input }) => reports.preview(input)),
      sendByHand: os.reports.sendByHand.handler(({ input }) => reports.sendByHand(input)),
    },
  };
}
