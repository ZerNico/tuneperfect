import path from "node:path";

import { type Client, createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import type { GameCounts, GameErrorReport } from "@tuneperfect/telemetry";
import { app, BrowserWindow, session, shell, webContents } from "electron";

import { caught } from "../src/lib/native/reports";
import { createCounts } from "./counts";
import { clearCrashDumps, watchCrashes } from "./crashes";
import { CONTENT_SECURITY_POLICY } from "./csp";
import { createErrorReports } from "./error-reports";
import { PRODUCT_NAME } from "./identity";
import { createLogger } from "./logger";
import { attachContextMenu, setApplicationMenu } from "./menu";
import { native } from "./native";
import { handleMediaProtocol } from "./protocols/media";
import { handleRendererProtocol } from "./protocols/renderer";
import { APP_ORIGIN, originOf, registerSchemes } from "./protocols/schemes";
import { createRpcHandler, listenForRpc } from "./rpc";
import { createSharing } from "./sharing";
import { SongFolders } from "./song-folders";
import { createSourceMaps } from "./source-maps";
import { JsonStores } from "./store";
import { cleanUpAfterTauri, migrateFromTauri } from "./tauri-migration";
import { createUpdateOutcome } from "./update-outcome";
import { loadWindowState, saveWindowState } from "./window-state";
import { startYoutubeEmbedServer } from "./youtube-embed/server";

/** Set by the dev script; packaged and preview builds load the bundled frontend instead. */
const devServerUrl = process.env.TUNEPERFECT_DEV_SERVER_URL;

const appUrl = devServerUrl ?? `${APP_ORIGIN}/`;
const appOrigin = devServerUrl ? new URL(devServerUrl).origin : APP_ORIGIN;

const rendererDir = path.join(__dirname, "../dist");

// Electron names the data and log directories after the app, so development builds get
// their own and never share settings, storage or the single-instance lock with a release.
app.setName(app.isPackaged ? PRODUCT_NAME : `${PRODUCT_NAME} Dev`);
// Every renderer is sandboxed, including any created later. Chromium can't do that for root, which systems like Batocera
// run everything as: it only starts with `--no-sandbox` there, and its processes crash when the sandbox is turned on again.
const isRoot = process.getuid?.() === 0;
if (!isRoot) app.enableSandbox();

// Chromium would route the game's audio to the system media controls: hardware media keys
// and the macOS "Now Playing" widget could then pause songs. The Tauri webview didn't.
app.commandLine.appendSwitch("disable-features", "HardwareMediaKeyHandling,MediaSessionService");

registerSchemes();
watchCrashes();

const logger = createLogger(app.getPath("logs"));

/** Stores and window state. `TUNEPERFECT_STORE_DIR` points it elsewhere, e.g. at a copy. */
const dataDir = process.env.TUNEPERFECT_STORE_DIR ?? app.getPath("userData");

const stores = new JsonStores(dataDir);

const api: {
  telemetry: {
    reportError: Client<object, GameErrorReport, void, Error>;
    count: Client<object, GameCounts, void, Error>;
  };
} = createORPCClient(
  new RPCLink({
    url: new URL("/rpc", process.env.TUNEPERFECT_API_URL || "http://localhost").href,
    // No lobby token or cookie: a report doesn't say who sent it. The API wants to see an app it knows.
    headers: { origin: APP_ORIGIN },
    fetch: (request, init) => fetch(request, { ...init, signal: AbortSignal.timeout(10_000) }),
  }),
);

/** Settled once the data directory is complete (see `migrateFromTauri`). */
let dataIsReady = () => {};
const dataReady = new Promise<void>((resolve) => {
  dataIsReady = resolve;
});
const sharing = createSharing(stores, dataReady);

const system: GameErrorReport["system"] = `${
  process.platform === "darwin" ? "macos" : process.platform === "win32" ? "windows" : "linux"
}-${process.arch === "arm64" ? "arm64" : "x64"}`;

const counts = createCounts({
  version: app.getVersion(),
  sharing,
  send: (batch) => api.telemetry.count(batch),
});
const updateOutcome = createUpdateOutcome(dataDir);

const reports = createErrorReports({
  version: app.getVersion(),
  system,
  sharing,
  send: (report) => api.telemetry.reportError(report),
  sources: createSourceMaps({ assets: path.join(rendererDir, "assets"), "dist-electron": __dirname }),
  onFirst: () => void counts.count("game.start", "with-error"),
});

/** `--songpath <dir>` / `-s <dir>`, repeatable, like the Tauri CLI plugin accepted. */
function songPathArgs(argv: string[]): string[] | null {
  const paths: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = argv[i + 1];
    if ((arg === "--songpath" || arg === "-s") && next) {
      paths.push(next);
      i++;
    } else if (arg?.startsWith("--songpath=")) {
      paths.push(arg.slice("--songpath=".length));
    }
  }
  return paths.length > 0 ? paths : null;
}

/** Applies the same CSP to pages from the Vite dev server, so problems show up in development. */
function applyDevelopmentCsp(url: string) {
  session.defaultSession.webRequest.onHeadersReceived({ urls: [`${url}/*`] }, (details, callback) => {
    if (details.resourceType !== "mainFrame") return callback({});
    callback({
      responseHeaders: { ...details.responseHeaders, "Content-Security-Policy": [CONTENT_SECURITY_POLICY] },
    });
  });
}

/** Reports a process that died by itself, not one that was closed. */
function processGone(code: "window.crashed" | "process.crashed", type: string, reason: string) {
  if (reason === "clean-exit") return;
  // Helpers are also killed by the system or on the way out. The window never should be.
  if (reason === "killed" && code === "process.crashed") return;
  logger.write("ERROR", "tuneperfect", `${type} process is gone: ${reason}`);
  void reports.report({ code, name: `${type} ${reason}`.replaceAll("-", "_"), message: "", stack: "" });
}

function createWindow(): BrowserWindow {
  const saved = loadWindowState(dataDir);

  const window = new BrowserWindow({
    title: PRODUCT_NAME,
    // First launch; afterwards the saved state replaces these.
    width: 800,
    height: 600,
    ...saved.bounds,
    useContentSize: true,
    backgroundColor: "#000000",
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      sandbox: !isRoot,
      nodeIntegration: false,
      devTools: !app.isPackaged,
      spellcheck: false,
      // The game clock runs on requestAnimationFrame and media time; don't let Chromium
      // throttle it when the window is occluded.
      backgroundThrottling: false,
      autoplayPolicy: "no-user-gesture-required",
      additionalArguments: [`--tp-version=${app.getVersion()}`],
    },
  });

  if (saved.maximized) window.maximize();
  if (saved.fullscreen) window.setFullScreen(true);
  window.once("ready-to-show", () => window.show());
  window.on("close", () => saveWindowState(dataDir, window));

  attachContextMenu(window.webContents);

  // No pinch zoom; the webview didn't zoom either.
  void window.webContents.setVisualZoomLevelLimits(1, 1);

  // Links to other sites open in the browser; the app window never navigates away.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event, url) => {
    if (originOf(url) !== appOrigin) event.preventDefault();
  });

  window.webContents.on("render-process-gone", (_event, { reason }) => processGone("window.crashed", "Window", reason));

  void window.loadURL(appUrl);
  return window;
}

async function start() {
  native.setLogSink((record) => logger.write(record.level, record.target, record.message));
  setApplicationMenu();
  void counts.count("game.start", "all");
  void counts.count("game.system", system);
  const updated = updateOutcome.take(app.getVersion());
  if (updated) void counts.count("updates.install", updated);
  if (clearCrashDumps()) void reports.report({ code: "game.crashed", name: "Crash", message: "", stack: "" });
  app.on("child-process-gone", (_event, { type, reason }) => processGone("process.crashed", type, reason));

  // Packaged apps get their icon from the bundle; in development the Dock would show Electron's.
  if (!app.isPackaged && process.platform === "darwin") {
    app.dock?.setIcon(path.join(__dirname, "../resources/icons/icon.png"));
  }

  migrateFromTauri(dataDir, logger);
  cleanUpAfterTauri(logger);
  dataIsReady();
  const songPaths = songPathArgs(process.argv);
  const songFolders = await SongFolders.atStartup(stores, songPaths ?? []);

  // Without it YouTube songs can't play, but everything else still works.
  const youtubeEmbed = await startYoutubeEmbedServer([appOrigin]).catch((error: unknown) => {
    logger.write("ERROR", "tuneperfect", `YouTube embed server failed to start: ${String(error)}`);
    return null;
  });

  // The only web permissions the game uses; everything else is denied, for requests and
  // for the synchronous checks behind APIs like navigator.permissions. Writing the clipboard
  // (copying error details) is allowed, reading it isn't.
  const permissions = new Set(["fullscreen", "screen-wake-lock", "clipboard-sanitized-write"]);
  const allowed = (url: string, permission: string) => originOf(url) === appOrigin && permissions.has(permission);
  session.defaultSession.setPermissionRequestHandler((contents, permission, callback) => {
    callback(allowed(contents.getURL(), permission));
  });
  session.defaultSession.setPermissionCheckHandler((_contents, permission, requestingOrigin) =>
    allowed(requestingOrigin, permission),
  );

  if (devServerUrl) applyDevelopmentCsp(appOrigin);
  else handleRendererProtocol(rendererDir, CONTENT_SECURITY_POLICY);
  handleMediaProtocol(appOrigin, (message) => logger.write("WARN", "media", message));

  const rpc = createRpcHandler({
    stores,
    songPaths,
    songFolders,
    youtubePlayerUrl: youtubeEmbed?.playerUrl ?? null,
    log: (level, message) => logger.write(level.toUpperCase(), "webview", message),
    reports,
    counts,
    updateOutcome,
  });
  listenForRpc(rpc, appOrigin, (id) => {
    const contents = webContents.fromId(id);
    // oxlint-disable-next-line typescript/no-unsafe-class-instance-assignment -- Electron returns its own BrowserWindow instance.
    return contents ? BrowserWindow.fromWebContents(contents) : null;
  });

  let quitting = false;
  app.on("before-quit", (event) => {
    if (quitting) {
      // Changes that came in during the quit sequence.
      stores.flushSync();
      return;
    }
    // Stop capture before the addon is torn down with the process, finish the store writes (in
    // order, the latest version last) and let the log catch up.
    quitting = true;
    event.preventDefault();
    void native
      .stopRecording()
      .catch(() => {})
      .then(() => stores.flush())
      .catch((error: unknown) => logger.write("ERROR", "tuneperfect", `Failed to save stores: ${String(error)}`))
      .then(() => logger.flush())
      .then(() => counts.flushBeforeQuit())
      // What crashed so far was reported while running.
      .then(() => clearCrashDumps())
      .finally(() => app.quit());
  });

  const window = createWindow();
  app.on("second-instance", () => {
    if (window.isMinimized()) window.restore();
    window.focus();
  });
}

for (const event of ["uncaughtException", "unhandledRejection"] as const) {
  process.on(event, (error: unknown) => {
    logger.write("ERROR", "tuneperfect", error instanceof Error ? (error.stack ?? error.message) : String(error));
    void reports.report(caught("main.error", error));
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("window-all-closed", () => app.quit());
  app.whenReady().then(start, (error: unknown) => {
    logger.write("ERROR", "tuneperfect", `Failed to start: ${error instanceof Error ? error.stack : String(error)}`);
    app.exit(1);
  });
}
