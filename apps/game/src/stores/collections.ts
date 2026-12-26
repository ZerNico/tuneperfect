import { PLAYLIST_NAME_MAX_LENGTH, playlistIdOf, playlistSource } from "@tuneperfect/webrtc/contracts/game";
import { createMemo, createRoot, createSignal, createStore, deep, snapshot } from "solid-js";
import * as v from "valibot";

import { localCatalog } from "~/lib/library/catalog";
import {
  BUILT_IN_POOLS,
  playlistSchema,
  songKey,
  type SongPool,
  type SongRef,
  songRefSchema,
} from "~/lib/library/types";
import { countFeature } from "~/lib/usage";
import { createPersistentStore } from "~/lib/utils/store";

import { songsStore } from "./songs";

const schema = v.object({
  version: v.literal(1),
  pool: v.union([
    v.picklist(BUILT_IN_POOLS),
    v.custom<`playlist:${string}`>((s) => typeof s === "string" && playlistIdOf(s) !== undefined),
  ]),
  favorites: v.array(songRefSchema),
  playlists: v.array(playlistSchema),
  recent: v.array(v.object({ ref: songRefSchema, at: v.number() })),
});

const store = createPersistentStore({
  filename: "collections.json",
  schema,
  defaults: { version: 1, pool: "mixed", playlists: [], favorites: [], recent: [] },
});
export const initializeCollections = store.initialize;
export const localLibrary = createRoot(() => createMemo(() => localCatalog(songsStore.songs()), { lazy: true }));

/** A song's identity in collections. A moved local file may still have its original path in a saved list. */
export function keyOf(ref: SongRef) {
  return ref.source === "local" ? (localLibrary().resolve(ref)?.key ?? songKey(ref)) : songKey(ref);
}

function unique(refs: SongRef[]) {
  return [...new Map(refs.map((ref) => [keyOf(ref), snapshot(ref)])).values()];
}

function createCollections() {
  const { state, setState } = store;
  // Phones page through a saved list. Invalidate only the edited one, even if its length didn't change.
  // A new connection fetches its own first page, so revisions needn't be persisted.
  const [revisions, setRevisions] = createStore<Record<string, number>>({});
  const changed = (source: string) =>
    setRevisions((draft) => {
      draft[source] = (draft[source] ?? 0) + 1;
    });
  // Skipping a download should neither reshuffle this session nor change the saved startup pool.
  const [skippedSync, setSkippedSync] = createSignal(false);
  // Consumers can safely hold a list while a popup is open or across an async load.
  const playlists = createMemo(() => snapshot(deep(state.playlists)));
  const playlist = (id: string) => playlists().find((p) => p.id === id);
  const favorites = createMemo(() => snapshot(deep(state.favorites)));
  const favoriteKeys = createMemo(() => new Set(favorites().map(keyOf)));
  const recent = createMemo(() => snapshot(deep(state.recent)));
  const valid = (name: string, except?: string) =>
    name.length > 0 &&
    name.length <= PLAYLIST_NAME_MAX_LENGTH &&
    !playlists().some((p) => p.id !== except && p.name.toLowerCase() === name.toLowerCase());

  function create(value: string, initial: SongRef[] = []) {
    const name = value.trim();
    if (!valid(name)) return;
    const id = crypto.randomUUID();
    const songs = unique(initial);
    setState((draft) => {
      draft.playlists.push({ id, name, songs });
    });
    return id;
  }
  function rename(id: string, value: string) {
    const name = value.trim();
    if (!playlist(id) || !valid(name, id)) return false;
    setState((draft) => {
      const target = draft.playlists.find((p) => p.id === id);
      if (target) target.name = name;
    });
    return true;
  }
  function remove(id: string) {
    setState((draft) => {
      const index = draft.playlists.findIndex((p) => p.id === id);
      if (index >= 0) draft.playlists.splice(index, 1);
      if (draft.pool === playlistSource(id)) draft.pool = "mixed";
    });
    setRevisions((draft) => {
      delete draft[playlistSource(id)];
    });
  }
  function edit(id: string, update: (songs: SongRef[]) => void) {
    setState((draft) => {
      const list = draft.playlists.find((p) => p.id === id);
      if (list) update(list.songs);
    });
    changed(playlistSource(id));
  }
  function add(id: string, refs: SongRef[]) {
    const existing = new Set(playlist(id)?.songs.map(keyOf));
    const additions = unique(refs).filter((ref) => !existing.has(keyOf(ref)));
    if (additions.length) edit(id, (songs) => songs.push(...additions));
  }
  function replace(id: string, index: number, ref: SongRef) {
    const list = playlist(id);
    if (!list?.songs[index] || list.songs.some((song) => keyOf(song) === keyOf(ref))) return false;
    const next = snapshot(ref);
    edit(id, (songs) => {
      // Replace the slot, not the reference: other playlists and the catalog may share it.
      songs[index] = next;
    });
    return true;
  }
  function removeAt(id: string, index: number) {
    edit(id, (songs) => {
      if (songs[index]) songs.splice(index, 1);
    });
  }
  function move(id: string, from: number, to: number) {
    edit(id, (songs) => {
      if (from !== to && songs[from] && songs[to]) songs.splice(to, 0, ...songs.splice(from, 1));
    });
  }
  function toggleFavorite(ref: SongRef) {
    const key = keyOf(ref);
    const index = favorites().findIndex((song) => keyOf(song) === key);
    const next = snapshot(ref);
    if (index === -1) countFeature("favorites");
    setState((draft) => {
      if (index === -1) draft.favorites.push(next);
      else draft.favorites.splice(index, 1);
    });
    changed("favorites");
  }
  function record(refs: SongRef[]) {
    const played = unique(refs).toReversed();
    const at = Date.now();
    const keys = new Set(played.map(keyOf));
    const previous = recent();
    const remove = previous.flatMap((item, i) => (keys.has(keyOf(item.ref)) ? [i] : [])).toReversed();
    setState((draft) => {
      for (const i of remove) draft.recent.splice(i, 1);
      draft.recent.unshift(...played.map((ref) => ({ ref, at })));
      if (draft.recent.length > 100) draft.recent.splice(100);
    });
    changed("recent");
  }
  return {
    revision: (source: string) => revisions[source] ?? 0,
    playlists,
    playlist,
    favorites,
    recent,
    create,
    rename,
    remove,
    add,
    removeAt,
    move,
    replace,
    record,
    toggleFavorite,
    favorite: (ref: SongRef) => favoriteKeys().has(keyOf(ref)),
    skippedSync,
    browseLocal: () => setSkippedSync(true),
    pool: (): SongPool => (skippedSync() ? "local" : state.pool),
    setPool: (pool: SongPool) => {
      setSkippedSync(false);
      setState((draft) => {
        draft.pool = pool;
      });
    },
  };
}
export const collectionsStore = createRoot(createCollections);
