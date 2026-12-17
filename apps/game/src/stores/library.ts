import { createEventListener } from "@solid-primitives/event-listener";
import { playlistIdOf, playlistSource } from "@tuneperfect/webrtc/contracts/game";
import { createEffect, createMemo, createRoot, createSignal, untrack } from "solid-js";

import { type SearchFieldScope, searchSongIds } from "~/hooks/use-song-filter";
import { t } from "~/lib/i18n";
import { libraryEntry, resolveCollection } from "~/lib/library/catalog";
import { createChartCache } from "~/lib/library/chart-cache";
import { type LibraryEntry, songKey, type SongPool, type SongRef } from "~/lib/library/types";
import { native } from "~/lib/native/client";
import { usdbSampleUrl } from "~/lib/native/media";
import type { UsdbSearchEntry } from "~/lib/native/types.gen";
import type { Song } from "~/lib/ultrastar/song";

import { collectionsStore, localLibrary } from "./collections";
import { localSettings } from "./local";
import { settingsStore } from "./settings";
import { songsStore } from "./songs";
import { usdbStore } from "./usdb";

type LibraryStatus = "disabled" | "loading" | "ready" | "syncing" | "offline" | "signed-out" | "error";

function createLibrary() {
  const configured = createMemo(() => !!usdbStore.credentials().username && !!usdbStore.credentials().password);
  const [networkDown, setNetworkDown] = createSignal(typeof navigator !== "undefined" && navigator.onLine === false);
  const offline = () => networkDown() || settingsStore.general().forceOfflineMode;
  const [failed, setFailed] = createSignal<ReadonlySet<string>>(new Set());
  const [syncError, setSyncError] = createSignal(false);
  const cache = createChartCache((songId) => native.usdb.getSong({ songId }));
  let checking: Promise<void> | undefined;
  let checkedAt = 0;
  let generation = 0;

  const online = createMemo(
    () => {
      const items = configured() ? usdbStore.catalog().map(libraryEntry) : [];
      return { items, byId: new Map(items.map((item) => [item.online!.songId, item])) };
    },
    { lazy: true },
  );
  // The catalog has no voice counts. Only learn a song's parts when we actually load its chart.
  // Use entry identity so a catalog edit invalidates that knowledge with no extra fetch.
  const parts = new WeakMap<UsdbSearchEntry, number>();
  const [partsRevision, bumpParts] = createSignal(0);
  function voiceCount(entry: LibraryEntry) {
    if (!entry.online) return entry.voiceCount;
    partsRevision();
    return parts.get(entry.online);
  }
  const mixed = createMemo(() => localLibrary().items.concat(online().items), { lazy: true });
  const resolve = (ref: SongRef) =>
    ref.source === "local" ? localLibrary().resolve(ref) : online().byId.get(ref.songId);
  const favorites = createMemo(() => resolveCollection(collectionsStore.favorites(), resolve), { lazy: true });
  const recent = createMemo(
    () => {
      const saved = collectionsStore.recent();
      const past = Object.entries(localSettings().playedSongs)
        .toSorted((a, b) => b[1] - a[1])
        .slice(0, 100);
      // Existing installs already have last-played times for local hashes.
      const old = past.flatMap(([hash, at]) => {
        const entry = localLibrary().byHash.get(hash);
        return entry ? [{ at, ref: entry.ref }] : [];
      });
      return resolveCollection(
        [...saved, ...old].toSorted((a, b) => b.at - a.at).map((item) => item.ref),
        resolve,
      ).slice(0, 100);
    },
    { lazy: true },
  );

  function entries(pool: SongPool): LibraryEntry[] {
    switch (pool) {
      case "local":
        return localLibrary().items;
      case "usdb":
        return online().items;
      case "mixed":
        return mixed();
      case "favorites":
        return favorites();
      case "recent":
        return recent();
      default:
        return resolveCollection(collectionsStore.playlist(playlistIdOf(pool)!)?.songs ?? [], resolve);
    }
  }
  function poolLabel(pool: SongPool) {
    switch (pool) {
      case "local":
      case "usdb":
      case "mixed":
      case "favorites":
      case "recent":
        return t(`library.${pool}`);
      default:
        return collectionsStore.playlist(playlistIdOf(pool)!)?.name ?? t("library.playlists");
    }
  }
  const pools = createMemo(() => {
    const ids: SongPool[] = ["local"];
    if (configured()) ids.push("mixed", "usdb");
    ids.push("favorites", "recent");
    for (const list of collectionsStore.playlists()) ids.push(playlistSource(list.id) as SongPool);
    return ids.map((id) => ({ id, label: poolLabel(id) }));
  });
  const pool = createMemo(() => {
    const pick = collectionsStore.pool();
    return pools().some((p) => p.id === pick) ? pick : configured() ? "mixed" : "local";
  });

  // Search each existing MiniSearch index once. Never build an index for each playlist.
  function searchKeys(source: SongPool, text: string, scope: Exclude<SearchFieldScope, "year">) {
    const keys = new Set<string>();
    if (source !== "usdb")
      for (const path of searchSongIds(songsStore.searchIndex(), text, scope)) keys.add(`local:${path}`);
    if (source !== "local" && configured())
      for (const id of searchSongIds(usdbStore.searchIndex(), text, scope)) keys.add(`usdb:${id}`);
    return keys;
  }
  function search(source: SongPool, query: string) {
    const text = query.trim();
    const songs = entries(source);
    if (!text) return songs;
    const keys = searchKeys(source, text, "all");
    return songs.filter((song) => keys.has(song.key));
  }

  const status = createMemo((): LibraryStatus => {
    if (!configured()) return "disabled";
    if (offline()) return "offline";
    if (!usdbStore.loggedIn()) return "signed-out";
    if (syncError()) return "error";
    if (!usdbStore.initialized() || !usdbStore.sessionActive() || usdbStore.syncing() || !usdbStore.catalog().length)
      return usdbStore.catalog().length ? "syncing" : "loading";
    return "ready";
  });
  /** What keeps USDB songs from working, as a short message (null while they work or still load). */
  const statusMessage = () => {
    switch (status()) {
      case "signed-out":
        return t("library.signedOut");
      case "offline":
        return t("library.offline");
      case "error":
        return t("library.retry");
      default:
        return null;
    }
  };
  const connected = () => configured() && usdbStore.loggedIn() && !offline();

  // Cached metadata remains browsable offline. Don't even assign remote sources:
  // images load on mount and the sample player preloads before it starts playing.
  function coverUrl(song: LibraryEntry | Song | null | undefined) {
    if (!song) return null;
    const online = "ref" in song ? song.ref.source === "usdb" : "songId" in song;
    return online && offline() ? null : song.coverUrl;
  }
  function sampleUrl(entry: LibraryEntry | null | undefined) {
    const url = entry?.online?.sampleUrl;
    return url && !offline() ? usdbSampleUrl(url) : null;
  }
  async function session() {
    if (!connected()) return false;
    return usdbStore.sessionActive() || usdbStore.login();
  }

  // Authenticate while reading and indexing the cache. Only pagination needs to wait
  // for both: it must use the last complete catalog's watermark.
  function warm(): Promise<void> {
    if (!configured()) return Promise.resolve();
    if (checking) return checking;
    if (usdbStore.catalog().length && usdbStore.sessionActive() && Date.now() - checkedAt < 300_000)
      return Promise.resolve();
    const started = generation;
    setSyncError(false);
    const flight = (async () => {
      const [, authenticated] = await Promise.all([usdbStore.initialize(), session()]);
      if (started !== generation || !connected()) return;
      const success = authenticated && (await usdbStore.syncCatalog());
      if (started !== generation) return;
      if (success) checkedAt = Date.now();
      else setSyncError(true);
    })()
      .catch((error: unknown) => {
        if (started === generation) setSyncError(true);
        console.error("Could not load USDB library", error);
      })
      .finally(() => {
        if (checking === flight) checking = undefined;
      });
    checking = flight;
    return flight;
  }

  function markFailed(ref: SongRef) {
    if (ref.source === "usdb") cache.forget(ref.songId);
    setFailed((prev) => new Set(prev).add(songKey(ref)));
  }
  function playable(entry: LibraryEntry) {
    if (failed().has(entry.key)) return false;
    // Callers pass entries from the current library, so a local one is still there.
    return entry.online ? connected() : !!entry.local;
  }
  async function load(entry: LibraryEntry): Promise<Song> {
    const current = resolve(entry.ref);
    if (current?.local) return current.local;
    const onlineEntry = current?.online;
    if (!onlineEntry || !(await session())) throw new Error("Song unavailable");
    const song = await cache.load(onlineEntry.songId, onlineEntry.usdbMtime);
    if (!connected() || resolve(entry.ref)?.online !== onlineEntry) throw new Error("USDB chart changed");
    if (parts.get(onlineEntry) !== song.voices.length) {
      parts.set(onlineEntry, song.voices.length);
      bumpParts((previous) => previous + 1);
    }
    return song;
  }
  async function retry(entry: LibraryEntry) {
    if (entry.online) cache.forget(entry.online.songId);
    const song = await load(entry);
    setFailed((prev) => {
      const next = new Set(prev);
      next.delete(entry.key);
      return next;
    });
    return song;
  }
  function invalidate() {
    generation++;
    checking = undefined;
    checkedAt = 0;
    cache.clear();
    setFailed(new Set<string>());
    setSyncError(false);
  }
  return {
    entries,
    resolve,
    search,
    searchKeys,
    voiceCount,
    coverUrl,
    sampleUrl,
    pools,
    poolLabel,
    pool,
    status,
    statusMessage,
    configured,
    warm,
    load,
    retry,
    playable,
    markFailed,
    invalidate,
    setNetworkDown,
  };
}

export const libraryStore = createRoot(createLibrary);

/** Start when saved settings arrive, not when the first online song is selected. */
export function useLibrarySync() {
  createEffect(
    () => [usdbStore.loggedIn(), libraryStore.configured(), settingsStore.general().forceOfflineMode] as const,
    ([loggedIn, configured]) => {
      libraryStore.invalidate();
      if (configured && loggedIn) void untrack(libraryStore.warm);
    },
  );
  createEventListener(window, "offline", () => libraryStore.setNetworkDown(true));
  createEventListener(window, "online", () => {
    libraryStore.setNetworkDown(false);
    libraryStore.invalidate();
    queueMicrotask(() => void libraryStore.warm());
  });
}
