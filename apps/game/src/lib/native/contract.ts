import { eventIterator, oc, type } from "@orpc/contract";
import { type CountKey, isCount } from "@tuneperfect/telemetry";
import * as v from "valibot";

import type { CaughtError } from "./reports";
import type {
  Microphone,
  ParseEvent,
  SongDirGroup,
  SongGroup,
  UnreadableSong,
  UsdbSearchEntry,
  UsdbSong,
  UsdbSongPreview,
  UsdbSyncProgressEvent,
} from "./types.gen";

/**
 * The contract between the renderer and Electron's main process, served over a
 * MessagePort (see `electron/rpc`; stream events go as structured clones, so binary data in
 * them stays binary). Inputs are validated with Valibot on the main side;
 * outputs come from trusted native code and are typed without runtime validation, which
 * keeps large payloads like a parsed song library cheap.
 */

const appErrorSchema = v.object({ type: v.string(), data: v.string() });

/** Every procedure can fail with the native layer's `AppError`, carried as `data`. */
const base = oc.errors({ NATIVE_ERROR: { data: appErrorSchema } });

const microphoneOptionsSchema = v.object({
  deviceId: v.nullish(v.string()),
  name: v.string(),
  channel: v.number(),
  gain: v.number(),
  threshold: v.number(),
  delay: v.number(),
});

const caughtErrorSchema = v.object({
  code: v.custom<CaughtError["code"]>((code) => typeof code === "string"),
  name: v.string(),
  message: v.string(),
  stack: v.string(),
});

/**
 * The songs come without their voices: those are packed into `notes`, one range per song (an
 * offset and a length in `noteRanges`, in the order of the groups and their songs).
 */
export type ParseSongsEvent =
  | ParseEvent
  | { type: "done"; groups: SongGroup[]; notes: Uint8Array; noteRanges: Uint32Array };

/**
 * The song folders that changed since the last parse or rescan, each replacing everything its
 * folder had before (no songs: the folder is gone). Notes are packed like `ParseSongsEvent`'s.
 * `missingRoots` are parsed folders that are gone right now (e.g. an unplugged drive); `pending`
 * means some folders were still being written to and a later rescan picks them up. Sent as the
 * one event of a stream, which (unlike a plain result) keeps the notes binary.
 */
export type RescannedSongs = {
  groups: SongDirGroup[];
  notes: Uint8Array;
  noteRanges: Uint32Array;
  missingRoots: string[];
  pending: boolean;
};

export type UsdbCatalogEvent =
  | ({ type: "progress" } & UsdbSyncProgressEvent)
  | { type: "done"; catalog: UsdbSearchEntry[] };

export type UpdateInstallEvent = { type: "progress"; downloaded: number; total: number | null };

export const contract = {
  microphones: {
    list: base.output(type<Microphone[]>()),
  },
  recording: {
    start: base.input(
      v.object({
        microphones: v.array(microphoneOptionsSchema),
        playbackEnabled: v.boolean(),
        playbackVolume: v.number(),
      }),
    ),
    stop: base,
    /**
     * Which of the recording's microphones are missing right now, by their position in `start`'s list: the current
     * state first, then every change. The recorder gets them back by itself once they're connected again.
     */
    missing: base.output(eventIterator(type<number[]>())),
  },
  pitch: {
    /** Pitch in Hz per microphone over the last `windowMs`; `-1` where there is none. */
    get: base.input(v.object({ windowMs: v.number() })).output(type<number[]>()),
    /**
     * Pitch frames while recording, about every 18 ms: `[sentMs, count, (mic, timeMs, hz, level) × count]`,
     * times on the audio clock, `hz` -1 without a pitch. Decode with `~/lib/audio/pitch-stream`.
     */
    stream: base.output(eventIterator(type<Float64Array>())),
  },
  songs: {
    /** Parses the given (granted) folders, streaming progress before the result. */
    parse: base.input(v.object({ paths: v.array(v.string()) })).output(eventIterator(type<ParseSongsEvent>())),
    /**
     * Re-parses what changed below the already parsed folders among `paths`; pass all of the
     * library's folders (folders left out are forgotten, unparsed ones are left to `parse`).
     */
    rescan: base.input(v.object({ paths: v.array(v.string()) })).output(eventIterator(type<RescannedSongs>())),
    /** The songs in a parsed folder that couldn't be read, as of the last parse or rescan. */
    unreadable: base.input(v.object({ path: v.string() })).output(type<UnreadableSong[]>()),
  },
  youtube: {
    /** The loopback page that hosts YouTube embeds, or `null` if its server couldn't start. */
    playerUrl: base.output(type<string | null>()),
  },
  usdb: {
    login: base.input(v.object({ username: v.string(), password: v.string() })).output(type<boolean>()),
    logout: base,
    isLoggedIn: base.output(type<boolean>()),
    fetchCatalog: base
      .input(v.object({ lastMtime: v.number(), lastSongIds: v.array(v.number()) }))
      .output(eventIterator(type<UsdbCatalogEvent>())),
    getSong: base.input(v.object({ songId: v.number() })).output(type<UsdbSong>()),
    getSongPreview: base.input(v.object({ songId: v.number() })).output(type<UsdbSongPreview>()),
  },
  /** JSON files in the app's data directory, one object each (settings.json, local.json, …). */
  store: {
    /**
     * The file's contents, or `null` if it doesn't exist (one that isn't a JSON object is moved aside and reads as
     * `null`). Fails when the file exists but can't be read: don't overwrite it then.
     */
    read: base.input(v.object({ file: v.string() })).output(type<Record<string, unknown> | null>()),
    write: base.input(v.object({ file: v.string(), data: v.record(v.string(), v.unknown()) })),
    /** Writes the file right away and resolves once it's on disk (`write` is debounced); fails if it couldn't. */
    writeNow: base.input(v.object({ file: v.string(), data: v.record(v.string(), v.unknown()) })),
  },
  dialog: {
    /** Lets the user pick a song folder and grants the app access to it. */
    pickFolder: base.output(type<string | null>()),
    /** Lets the user pick an image (PNG, JPEG or WebP) and returns it as a data URL. */
    pickImage: base.output(type<string | null>()),
    /** Asks where to save a playlist (`.upl` or `.m3u8`), suggesting `name`. Returns the picked path. */
    savePlaylist: base.input(v.object({ name: v.string() })).output(type<string | null>()),
    /** Writes text to the path `savePlaylist` just returned, once. Any other path fails. */
    writeSaved: base.input(v.object({ path: v.string(), contents: v.string() })),
    /**
     * Lets the user pick a playlist file (`.upl`, `.m3u`, `.m3u8`) and returns its path and bytes as base64
     * (a plain result can't carry binary, and the encoding is only known once the bytes are seen).
     */
    openPlaylist: base.output(type<{ path: string; data: string } | null>()),
  },
  window: {
    toggleFullscreen: base,
  },
  updates: {
    /** The newer version this installation can update itself to, if there is one. */
    check: base.output(type<{ version: string } | null>()),
    /** Downloads, verifies and installs the update from the last check, then restarts. */
    install: base.output(eventIterator(type<UpdateInstallEvent>())),
  },
  app: {
    /** Song folders passed with `--songpath`/`-s`, or `null` when none were given. */
    songPaths: base.output(type<string[] | null>()),
    /** Quits the app (pending settings are saved first). */
    exit: base,
    log: base.input(v.object({ level: v.picklist(["warn", "error"]), message: v.string() })),
  },
  /** Errors and counters for the API. The main process removes everything personal, and asks the settings whether to send them. */
  reports: {
    add: base.input(caughtErrorSchema),
    count: base.input(v.custom<CountKey>((key) => Array.isArray(key) && isCount(String(key[0]), String(key[1])))),
    /** What `sendByHand` would send. */
    preview: base.input(caughtErrorSchema).output(type<string>()),
    sendByHand: base.input(caughtErrorSchema),
  },
};

export type NativeContract = typeof contract;
