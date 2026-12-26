import { PLAYLIST_NAME_MAX_LENGTH } from "@tuneperfect/webrtc/contracts/game";
import { For, Show } from "solid-js";

import Plate from "~/components/ui/plate";
import { createListNavigation } from "~/hooks/list-navigation";
import { topLayer } from "~/hooks/navigation";
import { t } from "~/lib/i18n";
import type { Playlist } from "~/lib/library/types";
import { native } from "~/lib/native/client";
import {
  decodeText,
  formatOf,
  parseM3u,
  parseUpl,
  type PlaylistSong,
  resolveEntryPath,
  sanitizeFileName,
  writeM3u,
  writeUpl,
} from "~/lib/playlists/formats";
import {
  type ImportEntry,
  type MatchCandidate,
  matchEntries,
  songMatchKey,
  uniquePlaylistName,
} from "~/lib/playlists/match";
import { popup } from "~/lib/popup";
import { notify } from "~/lib/toast";
import { countFeature } from "~/lib/usage";
import { collectionsStore, localLibrary } from "~/stores/collections";
import { libraryStore } from "~/stores/library";

import { Dialog } from "./dialog";

const fileName = (path: string) => path.split(/[\\/]/).at(-1) ?? path;
/** The most songs read from one file, and the most missing ones listed. */
const IMPORT_MAX_SONGS = 10_000;
const MISSING_SHOWN = 100;
// One import or export at a time: a phone pressing again while a dialog is open does nothing.
let sharing = false;
async function once<T>(run: () => Promise<T>): Promise<T | undefined> {
  if (sharing) return;
  sharing = true;
  try {
    return await run();
  } finally {
    sharing = false;
  }
}

/** Saves a playlist as `.upl` (every song) or `.m3u8` (songs with a local file), as the user picks. */
export const exportPlaylist = (playlist: Playlist) => once(() => saveAs(playlist));
async function saveAs(playlist: Playlist) {
  let path: string | null;
  try {
    path = await native.dialog.savePlaylist({ name: sanitizeFileName(playlist.name) });
  } catch {
    return notify({ intent: "error", message: t("playlists.exportFailed") });
  }
  // A phone may have changed the playlist while the dialog was open. Save what it holds now.
  const now = collectionsStore.playlist(playlist.id);
  if (!path || !now) return;
  const entries = now.songs.map((ref) => ({ ref, entry: libraryStore.resolve(ref) }));
  const songs: PlaylistSong[] = entries.map(({ ref, entry }) => ({
    artist: entry?.artist ?? ref.artist,
    title: entry?.title ?? ref.title,
  }));

  let contents: string;
  let skipped = 0;
  if (formatOf(path) === "m3u") {
    // A USDB song has no file, unless the library also has it locally.
    const localByName = new Map(localLibrary().items.map((item) => [songMatchKey(item), item]));
    const files = entries.flatMap(({ ref, entry }, index) => {
      const song = songs[index]!;
      const txtPath =
        entry?.local?.txtPath ??
        (ref.source === "local" ? ref.txtPath : localByName.get(songMatchKey(song))?.local?.txtPath);
      return txtPath ? [{ ...song, path: txtPath }] : [];
    });
    skipped = songs.length - files.length;
    if (!files.length) return notify({ intent: "info", message: t("playlists.exportNoFiles") });
    contents = writeM3u(files);
  } else {
    contents = writeUpl(now.name, songs);
  }

  try {
    await native.dialog.writeSaved({ path, contents });
  } catch {
    return notify({ intent: "error", message: t("playlists.exportFailed") });
  }
  countFeature("playlist-export");
  const file = fileName(path);
  notify({
    intent: "success",
    message: t(
      skipped === 0
        ? "playlists.exported"
        : skipped === 1
          ? "playlists.exportedSkippedOne"
          : "playlists.exportedSkipped",
      { file, count: skipped },
    ),
  });
}

function candidates(): { local: MatchCandidate[]; usdb: MatchCandidate[] } {
  return { local: localLibrary().items, usdb: libraryStore.entries("usdb") };
}

/** Reads a playlist file the user picks into a new playlist. Resolves with its id, if one was made. */
export const importPlaylist = () => once(readPlaylist);
async function readPlaylist(): Promise<string | undefined> {
  let file: { path: string; data: string } | null;
  try {
    file = await native.dialog.openPlaylist();
  } catch {
    notify({ intent: "error", message: t("playlists.importFailed") });
    return;
  }
  if (!file) return;
  const text = decodeText(Uint8Array.from(atob(file.data), (char) => char.charCodeAt(0)));
  const baseName = fileName(file.path).replace(/\.[^.]+$/, "");
  let name = baseName;
  let entries: ImportEntry[];
  if (formatOf(file.path) === "m3u") {
    entries = parseM3u(text).map((entry) => ({ path: resolveEntryPath(entry.path, file.path), song: entry.song }));
  } else {
    const upl = parseUpl(text);
    name = upl.name ?? baseName;
    entries = upl.songs.map((song) => ({ song }));
  }
  entries = entries.slice(0, IMPORT_MAX_SONGS);
  if (!entries.length) {
    notify({ intent: "info", message: t("playlists.importEmpty") });
    return;
  }

  const result = matchEntries(entries, candidates());
  if (!result.found.length) {
    notify({ intent: "info", message: t("playlists.importNoMatches") });
    return;
  }
  const existing = collectionsStore.playlists().map((playlist) => playlist.name);
  const title = uniquePlaylistName(name || t("playlists.title"), existing, PLAYLIST_NAME_MAX_LENGTH);
  const id = collectionsStore.create(title, result.found);
  if (!id) {
    notify({ intent: "error", message: t("playlists.importFailed") });
    return;
  }
  countFeature("playlist-import");
  // A song listed twice is in the playlist once.
  const found = collectionsStore.playlist(id)?.songs.length ?? result.found.length;
  await showSummary({ name: title, found, total: found + result.missing.length, missing: result.missing });
  return id;
}

interface Summary {
  name: string;
  found: number;
  total: number;
  missing: PlaylistSong[];
}

function showSummary(summary: Summary) {
  const layer = topLayer() + 1;
  return popup.show<true>({
    backdrop: "panel",
    render: (resolve) => <ImportSummary {...summary} layer={layer} done={() => resolve(true)} />,
  });
}

function ImportSummary(props: Summary & { layer: number; done: () => void }) {
  const list = createListNavigation({
    count: 1,
    get layer() {
      return props.layer;
    },
    actions: { back: props.done },
    onActivate: props.done,
  });
  return (
    <Dialog title={t("playlists.imported", { name: props.name })} back={props.done}>
      <p class="text-xl font-bold text-white/85">
        {t("playlists.importFound", { found: props.found, total: props.total })}
      </p>
      <Show when={props.missing.length}>
        <p class="text-lg font-bold text-yellow-300">{t("playlists.importMissing", { count: props.missing.length })}</p>
        <ul class="styled-scrollbars -mt-2 flex max-h-[30cqh] min-h-0 flex-col divide-y divide-white/15 overflow-y-auto pr-2">
          <For each={props.missing.slice(0, MISSING_SHOWN)}>
            {(song) => (
              <li class="truncate py-2 text-lg font-bold">
                {song.artist ? `${song.artist} · ${song.title}` : song.title}
              </li>
            )}
          </For>
        </ul>
      </Show>
      <Plate
        as="button"
        size="sm"
        gradient="gradient-sing"
        class="h-14 shrink-0"
        selected={list.isSelected(0)}
        contentClass="flex items-center justify-center text-xl font-bold"
        onClick={props.done}
      >
        {t("playlists.open")}
      </Plate>
    </Dialog>
  );
}
