/**
 * Playlist files other UltraStar games read: UltraStar Deluxe's `.upl` and M3U/M3U8.
 *
 * `.upl`, as USDX reads it (`src/base/UPlaylist.pas`): one line per entry, any line ending. A line
 * without a `:` is ignored. A line starting with `#` is a command, its name (before the first `:`,
 * trimmed, case-insensitive) `Name` or `FixedOrder`; anything else is a comment. Every other line is
 * a song, split at its first `:` into artist and title, both trimmed. USDX reads the bytes as UTF-8
 * without stripping a BOM, and writes CRLF lines without one. Its songs match by exact artist and title.
 */

export interface PlaylistSong {
  artist: string;
  title: string;
}

export interface UplPlaylist {
  name?: string;
  songs: PlaylistSong[];
}

export interface M3uEntry {
  /** The entry's path as written (a `file://` URL is turned into a path). */
  path: string;
  /** Artist and title from the `#EXTINF` line before it, if it had both. */
  song?: PlaylistSong;
}

export type PlaylistFormat = "upl" | "m3u";

const lines = (text: string) => text.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/);
// Keeps a value on its line: a line break in a name would start a new entry.
const oneLine = (value: string) => value.replace(/[\r\n]+/g, " ").trim();

/** The format a playlist file's name says, if it's one of ours. */
export function formatOf(fileName: string): PlaylistFormat | undefined {
  const ext = /\.([^./\\]+)$/.exec(fileName)?.[1]?.toLowerCase();
  if (ext === "upl") return "upl";
  if (ext === "m3u" || ext === "m3u8") return "m3u";
}

/** The file's text: UTF-8 (BOM or not) or UTF-16 with a BOM, otherwise Windows-1252 like older UltraStar files. */
export function decodeText(bytes: Uint8Array) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  try {
    // Drops a UTF-8 BOM.
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/**
 * Splits a song line into artist and title. USDX splits at the first `:`, which breaks an artist that
 * contains one ("Re:Mix : Song"). Our own files always write ` : `, so its first occurrence is preferred.
 */
function splitSong(line: string): PlaylistSong | undefined {
  const spaced = line.indexOf(" : ");
  const at = spaced >= 0 ? spaced + 1 : line.indexOf(":");
  if (at < 0) return;
  const artist = line.slice(0, at).trim();
  const title = line.slice(at + 1).trim();
  return artist || title ? { artist, title } : undefined;
}

export function parseUpl(text: string): UplPlaylist {
  const playlist: UplPlaylist = { songs: [] };
  for (const line of lines(text)) {
    if (!line.trim()) continue;
    if (line.trimStart().startsWith("#")) {
      const at = line.indexOf(":");
      if (at < 0) continue;
      const command = line
        .slice(line.indexOf("#") + 1, at)
        .trim()
        .toUpperCase();
      const value = line.slice(at + 1).trim();
      if (command === "NAME" && value) playlist.name = value;
      continue;
    }
    const song = splitSong(line);
    if (song) playlist.songs.push(song);
  }
  return playlist;
}

/** A `.upl` the way USDX writes one (CRLF, UTF-8 without a BOM), in the playlist's order. */
export function writeUpl(name: string, songs: readonly PlaylistSong[]) {
  const title = oneLine(name);
  const out = [
    "######################################",
    "#Ultrastar Deluxe Playlist Format v1.0",
    `#Playlist ${title} with ${songs.length} Songs.`,
    "######################################",
    `#Name: ${title}`,
    "#FixedOrder: On",
    "#Songs:",
    ...songs.map((song) => `${oneLine(song.artist)} : ${oneLine(song.title)}`),
  ];
  return out.join("\r\n") + "\r\n";
}

function fileUrlPath(value: string) {
  if (!/^file:\/\//i.test(value)) return value;
  try {
    const url = new URL(value);
    const path = decodeURIComponent(url.pathname);
    // file:///C:/Music → C:/Music, file://server/share → //server/share
    if (/^\/[a-z]:/i.test(path)) return path.slice(1);
    return url.host ? `//${url.host}${path}` : path;
  } catch {
    return value;
  }
}

/** `Artist - Title` from `#EXTINF:<seconds>[ attributes],<display>`. */
function extinfSong(line: string): PlaylistSong | undefined {
  const comma = line.indexOf(",");
  if (comma < 0) return;
  const display = line.slice(comma + 1).trim();
  const dash = display.indexOf(" - ");
  if (dash < 0) return;
  const artist = display.slice(0, dash).trim();
  const title = display.slice(dash + 3).trim();
  return artist && title ? { artist, title } : undefined;
}

export function parseM3u(text: string): M3uEntry[] {
  const entries: M3uEntry[] = [];
  let info: PlaylistSong | undefined;
  for (const raw of lines(text)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("#")) {
      if (/^#EXTINF:/i.test(line)) info = extinfSong(line);
      continue;
    }
    entries.push({ path: fileUrlPath(line), ...(info && { song: info }) });
    info = undefined;
  }
  return entries;
}

/** An M3U8 for players and other games: absolute `.txt` paths with `#EXTINF` lines. */
export function writeM3u(songs: readonly (PlaylistSong & { path: string })[]) {
  const out = ["#EXTM3U"];
  for (const song of songs) out.push(`#EXTINF:-1,${oneLine(song.artist)} - ${oneLine(song.title)}`, oneLine(song.path));
  return out.join("\n") + "\n";
}

// Paths, without Node: the renderer has no `path` module. Both separators are accepted.
const isWindowsPath = (path: string) => /^[a-z]:[\\/]/i.test(path) || /^[\\/]{2}[^\\/]/.test(path);
export const isAbsolutePath = (path: string) => path.startsWith("/") || path.startsWith("\\") || isWindowsPath(path);

/** `path` with `.` and `..` resolved, `/` as separator, no trailing one. */
export function normalizePath(path: string) {
  const unc = /^[\\/]{2}[^\\/]/.test(path);
  const parts = path.split(/[\\/]+/);
  const out: string[] = [];
  for (const part of parts) {
    if (part === "." || (part === "" && out.length)) continue;
    if (part === ".." && out.length > 1) out.pop();
    else if (part !== "..") out.push(part);
  }
  const joined = out.join("/") || "/";
  return unc ? `/${joined}` : joined;
}

export function dirname(path: string) {
  const normal = normalizePath(path);
  const at = normal.lastIndexOf("/");
  return at <= 0 ? normal.slice(0, at + 1) || "." : normal.slice(0, at);
}

/** An entry's path, made absolute against the folder of the playlist file it came from. */
export function resolveEntryPath(entry: string, playlistPath: string) {
  const folder = dirname(playlistPath);
  return normalizePath(isAbsolutePath(entry) ? entry : `${folder.endsWith("/") ? folder : `${folder}/`}${entry}`);
}

/** A file name for `name` that every OS accepts, without the extension. */
export function sanitizeFileName(name: string) {
  const clean = name
    // oxlint-disable-next-line no-control-regex
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+|[. ]+$/g, "")
    .slice(0, 120)
    .trim();
  if (!clean) return "playlist";
  // Windows reserves these names whatever follows the first dot ("con.upl", "con.foo.upl").
  return clean.replace(/^(con|prn|aux|nul|com\d|lpt\d)(?=\.|$)/i, "$1_playlist");
}
