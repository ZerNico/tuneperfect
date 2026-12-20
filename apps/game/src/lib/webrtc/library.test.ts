import { playlistIdOf, type RequestMode } from "@tuneperfect/webrtc/contracts/game";
import { createRoot, createSignal, flush } from "solid-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { libraryEntry } from "~/lib/library/catalog";
import type { LibraryEntry, SongRef } from "~/lib/library/types";
import { useRemoteQueueStart } from "~/lib/queue/remote-start";
import type { LocalSong } from "~/lib/ultrastar/song";
import { collectionsStore, initializeCollections } from "~/stores/collections";

import { dispatchLibrary, pageLibrary, watchLibrary } from "./library";

const local = {
  title: "Local",
  artist: "Artist",
  txtPath: "/secret/local.txt",
  hash: "hash1",
  voiceCount: 1,
  notes: new Uint8Array(),
} as unknown as LocalSong;
const localEntry = libraryEntry(local);
const usdbRef: SongRef = { source: "usdb", songId: 42, title: "Online", artist: "Band" };
const usdbEntry: LibraryEntry = { key: "usdb:42", ref: usdbRef, title: "Online", artist: "Band", coverUrl: null };
/** USDB's catalog: 120 songs, every tenth one by Abba, every third one German, the later ones more viewed. */
const catalog: LibraryEntry[] = Array.from({ length: 120 }, (_, i) => {
  const artist = i % 10 ? "Band" : "Abba";
  const ref: SongRef = { source: "usdb", songId: 1000 + i, title: `Song ${i}`, artist };
  return {
    key: `usdb:${1000 + i}`,
    ref,
    title: ref.title,
    artist,
    coverUrl: null,
    year: 1970 + (i % 30),
    views: i,
    language: i % 3 ? "English" : "German",
  };
});

/** The local songs as the song select has them, in the library's own order. */
const localLibrary: LibraryEntry[] = (
  [
    ["Help", "Beatles", 1965, 3, "Rock", 1],
    ["Mamma Mia", "ABBA", 1975, 1, "Pop", 2],
    ["Hello", "Adele", 2015, 2, "Pop, Soul", 1],
  ] as const
).map(([title, artist, year, createdAt, genre, voiceCount], i) => {
  const ref: SongRef = { source: "local", txtPath: `/songs/${i}.txt`, hash: `local${i}`, title, artist };
  return {
    key: `local:${ref.txtPath}`,
    ref,
    title,
    artist,
    coverUrl: null,
    local: { txtPath: ref.txtPath } as LocalSong,
    year,
    createdAt,
    genre,
    voiceCount,
  };
});

const [controllers, setControllers] = createSignal<string[]>(["host"]);
const [requestMode, setRequestMode] = createSignal<RequestMode>("open");
let usdbOnline = true;
let spots = 1;
const addMany = vi.fn((refs: SongRef[]) => refs.length);
const next = vi.fn();
const medley = vi.fn();

vi.mock("~/lib/i18n", () => ({ t: (key: string) => key }));
vi.mock("~/lib/remote", () => ({
  OK: { ok: true },
  NOT_ALLOWED: { ok: false, reason: "not-allowed" },
  STALE: { ok: false, reason: "stale" },
  UNAVAILABLE: { ok: false, reason: "unavailable" },
}));
vi.mock("~/lib/native/client", () => ({ native: { store: { read: async () => null, write: async () => {} } } }));
vi.mock("~/lib/phone-mic/spots", () => ({ singerSpots: () => Array.from({ length: spots }, () => ({})) }));
vi.mock("~/stores/songs", () => ({
  songsStore: { songs: () => [local], songsByHash: () => new Map([[local.hash, local]]) },
}));
vi.mock("~/stores/library", () => ({
  libraryStore: {
    resolve: (ref: SongRef) =>
      ref.source === "local"
        ? ref.txtPath === local.txtPath
          ? localEntry
          : undefined
        : ref.songId === 42
          ? usdbEntry
          : undefined,
    playable: (entry: LibraryEntry) => !!entry.local || usdbOnline,
    coverUrl: (entry?: LibraryEntry) => entry?.coverUrl ?? null,
    entries: (pool: string) => (pool === "usdb" ? catalog : pool === "local" ? localLibrary : [localEntry]),
    searchKeys: (source: string, query: string) =>
      new Set(
        (source === "usdb" ? catalog : source === "local" ? localLibrary : [])
          .filter((entry) => entry.artist.toLowerCase().includes(query.toLowerCase()))
          .map((entry) => entry.key),
      ),
    voiceCount: (entry: LibraryEntry) => entry.voiceCount,
  },
}));
vi.mock("~/stores/lobby", () => ({
  lobbyStore: {
    remoteControlIds: () => controllers(),
    requestMode: () => requestMode(),
    setRequestMode: (mode: RequestMode) => setRequestMode(mode),
  },
}));
vi.mock("~/stores/queue-state", () => ({
  queueStore: {
    online: () => [{ id: "host" }, { id: "guest" }],
    addMany: (refs: SongRef[]) => addMany(refs),
    next: () => ({ id: "q1" }),
    medleySongs: () => [{}, {}],
    state: () => ({ upcoming: [], requests: [] }),
  },
}));

const first = async <T>(stream: AsyncGenerator<T>) => {
  const value = (await stream.next()).value as T;
  await stream.return(undefined as never);
  return value;
};

beforeEach(async () => {
  await initializeCollections();
  for (const list of collectionsStore.playlists()) collectionsStore.remove(list.id);
  for (const ref of collectionsStore.favorites()) collectionsStore.toggleFavorite(ref);
  setControllers(["host"]);
  setRequestMode("open");
  usdbOnline = true;
  spots = 1;
  addMany.mockClear();
  next.mockClear();
  medley.mockClear();
  flush();
});

describe("phone library", () => {
  it("notifies a connected phone of reorders and replacements without invalidating the other lists", async () => {
    const id = collectionsStore.create("Party", [localEntry.ref, usdbRef])!;
    flush();
    const stream = watchLibrary("guest");
    try {
      const sources = async () => (await stream.next()).value!.sources;
      const before = await sources();
      collectionsStore.move(id, 0, 1);
      flush();
      const moved = await sources();
      expect(moved.slice(0, 2)).toEqual(before.slice(0, 2));
      expect(moved[2]!.count).toBe(2);
      expect(moved[2]!.revision).not.toBe(before[2]!.revision);
      collectionsStore.replace(id, 1, catalog[0]!.ref);
      flush();
      const replaced = await sources();
      expect(localEntry.ref).toMatchObject({ source: "local", hash: "hash1" });
      expect(collectionsStore.playlist(id)?.songs[1]).toEqual(catalog[0]!.ref);
      expect(replaced[2]!.count).toBe(2);
      expect(replaced[2]!.revision).not.toBe(moved[2]!.revision);
    } finally {
      await stream.return(undefined as never);
    }
  });

  it("updates recently played when replaying a song doesn't increase the count", async () => {
    const recent = async () => (await first(watchLibrary("guest"))).sources.find((item) => item.id === "recent")!;
    collectionsStore.record([localEntry.ref]);
    flush();
    const before = await recent();
    collectionsStore.record([localEntry.ref]);
    flush();
    const after = await recent();
    expect(after.count).toBe(before.count);
    expect(after.revision).not.toBe(before.revision);
  });

  it("lets everyone in the lobby browse, but only full control change anything", async () => {
    collectionsStore.create("Party", [localEntry.ref, usdbRef]);
    flush();
    expect(await first(watchLibrary("stranger"))).toMatchObject({ full: false, sources: [] });
    const guest = await first(watchLibrary("guest"));
    expect(guest.full).toBe(false);
    expect(guest.favorites).toEqual([]);
    expect(guest.requestMode).toBeUndefined();
    expect(guest.sources.map((source) => source.kind)).toEqual(["favorites", "recent", "playlist"]);
    const party = guest.sources[2]!;
    const partyId = playlistIdOf(party.id)!;
    expect(party).toMatchObject({ name: "Party", count: 2 });
    const songs = pageLibrary("guest", { source: party.id, query: "", offset: 0, limit: 50, sort: "order" });
    expect(songs?.songs).toEqual([
      { songId: "hash1", title: "Local", artist: "Artist", available: true },
      { songId: "usdb:42", title: "Online", artist: "Band", available: true },
    ]);
    expect(JSON.stringify(songs)).not.toContain("/secret/");
    expect(pageLibrary("guest", { source: "playlist:gone", query: "", offset: 0, limit: 50 })).toEqual({
      total: 0,
      songs: [],
    });
    expect(pageLibrary("stranger", { source: party.id, query: "", offset: 0, limit: 50 })).toEqual({
      total: 0,
      songs: [],
    });

    const actions = [
      { type: "favorite", songId: "hash1", favorite: true },
      { type: "playlist.add", playlist: partyId, songId: "hash1" },
      { type: "playlist.remove", playlist: partyId, songId: "hash1" },
      { type: "playlist.create", name: "Mine" },
      { type: "playlist.queue", playlist: partyId },
      { type: "queue.start", medley: false },
      { type: "requests", mode: "disabled" },
    ] as const;
    for (const action of actions)
      expect(dispatchLibrary("guest", action)).toEqual({ ok: false, reason: "not-allowed" });
    flush();
    expect(collectionsStore.favorites()).toEqual([]);
    expect(collectionsStore.playlists()).toHaveLength(1);
    expect(requestMode()).toBe("open");
    expect(addMany).not.toHaveBeenCalled();
    // Control is checked again on every action.
    setControllers(["guest"]);
    flush();
    expect(dispatchLibrary("guest", { type: "requests", mode: "approval" }).ok).toBe(true);
    flush();
    expect(requestMode()).toBe("approval");
    expect((await first(watchLibrary("guest"))).requestMode).toBe("approval");
  });

  it("sets favorites to the desired state, also for songs the library doesn't have right now", async () => {
    expect(dispatchLibrary("host", { type: "favorite", songId: "usdb:42", favorite: true }).ok).toBe(true);
    flush();
    // A second phone asking for the same state doesn't toggle it back.
    expect(dispatchLibrary("host", { type: "favorite", songId: "usdb:42", favorite: true }).ok).toBe(true);
    flush();
    expect((await first(watchLibrary("host"))).favorites).toEqual(["usdb:42"]);
    usdbOnline = false;
    const missing: SongRef = { source: "usdb", songId: 7, title: "Gone", artist: "Band" };
    collectionsStore.toggleFavorite(missing);
    flush();
    // Favorites sort like on the TV: by artist, then title ("Gone" before "Online").
    const songs = pageLibrary("host", { source: "favorites", query: "", offset: 0, limit: 50 });
    expect(songs?.songs.map((song) => [song.songId, song.available])).toEqual([
      ["usdb:7", false],
      ["usdb:42", false],
    ]);
    expect(dispatchLibrary("host", { type: "favorite", songId: "usdb:7", favorite: false }).ok).toBe(true);
    expect(dispatchLibrary("host", { type: "favorite", songId: "usdb:999", favorite: true })).toEqual({
      ok: false,
      reason: "stale",
    });
    expect(dispatchLibrary("host", { type: "favorite", songId: "/secret/local.txt", favorite: true }).ok).toBe(false);
    flush();
    expect(collectionsStore.favorites().map((ref) => ref.title)).toEqual(["Online"]);
  });

  it("adds and removes playlist songs by song id and creates playlists with the TV's name rules", () => {
    const created = dispatchLibrary("host", { type: "playlist.create", name: "  Friday ", songId: "hash1" });
    expect(created).toMatchObject({ ok: true });
    const id = created.ok ? created.playlist! : "";
    flush();
    expect(collectionsStore.playlist(id)?.name).toBe("Friday");
    expect(collectionsStore.playlist(id)?.songs.map((ref) => ref.title)).toEqual(["Local"]);
    expect(dispatchLibrary("host", { type: "playlist.create", name: "friday" })).toEqual({
      ok: false,
      reason: "unavailable",
    });
    expect(dispatchLibrary("host", { type: "playlist.create", name: "   " }).ok).toBe(false);
    expect(dispatchLibrary("host", { type: "playlist.create", name: "x".repeat(81) }).ok).toBe(false);
    expect(dispatchLibrary("host", { type: "playlist.create", name: "Other", songId: "usdb:999" }).ok).toBe(false);

    expect(dispatchLibrary("host", { type: "playlist.add", playlist: id, songId: "usdb:42" }).ok).toBe(true);
    flush();
    // Already there: nothing doubles.
    expect(dispatchLibrary("host", { type: "playlist.add", playlist: id, songId: "usdb:42" }).ok).toBe(true);
    flush();
    expect(collectionsStore.playlist(id)?.songs.map((ref) => ref.title)).toEqual(["Local", "Online"]);
    expect(dispatchLibrary("host", { type: "playlist.add", playlist: "gone", songId: "hash1" }).ok).toBe(false);
    expect(dispatchLibrary("host", { type: "playlist.add", playlist: id, songId: "unknown" }).ok).toBe(false);

    expect(dispatchLibrary("host", { type: "playlist.remove", playlist: id, songId: "hash1" }).ok).toBe(true);
    flush();
    expect(dispatchLibrary("host", { type: "playlist.remove", playlist: id, songId: "hash1" })).toEqual({
      ok: false,
      reason: "stale",
    });
    expect(dispatchLibrary("host", { type: "playlist.remove", playlist: "gone", songId: "usdb:42" }).ok).toBe(false);
    expect(collectionsStore.playlist(id)?.songs.map((ref) => ref.title)).toEqual(["Online"]);
  });

  it("queues a playlist's playable songs and reports how many were added", () => {
    const id = collectionsStore.create("Set", [localEntry.ref, usdbRef])!;
    flush();
    usdbOnline = false;
    expect(dispatchLibrary("host", { type: "playlist.queue", playlist: id })).toEqual({ ok: true, added: 1 });
    expect(addMany).toHaveBeenLastCalledWith([localEntry.ref]);
    expect(dispatchLibrary("host", { type: "playlist.queue", playlist: "gone" }).ok).toBe(false);
    // A local song edited since it was saved queues as the library has it now (its new hash).
    const edited = collectionsStore.create("Edited", [
      { source: "local", txtPath: local.txtPath, hash: "before-edit", title: "Local", artist: "Artist" },
    ])!;
    flush();
    expect(dispatchLibrary("host", { type: "playlist.queue", playlist: edited })).toEqual({ ok: true, added: 1 });
    expect(addMany).toHaveBeenLastCalledWith([localEntry.ref]);
    // Nothing that can play right now: nothing queued.
    const offline = collectionsStore.create("Offline", [usdbRef])!;
    flush();
    expect(dispatchLibrary("host", { type: "playlist.queue", playlist: offline })).toEqual({
      ok: false,
      reason: "unavailable",
    });
    expect(addMany).toHaveBeenCalledTimes(2);
  });

  it("starts the queue only while a screen that offers it is mounted and nothing covers it", async () => {
    expect(dispatchLibrary("host", { type: "queue.start", medley: false })).toEqual({
      ok: false,
      reason: "not-allowed",
    });
    expect((await first(watchLibrary("host"))).canStart).toBe(false);
    const [enabled, setEnabled] = createSignal(false);
    const dispose = createRoot((dispose) => {
      useRemoteQueueStart({ enabled, loading: () => false, next, medley });
      return dispose;
    });
    try {
      flush();
      expect(dispatchLibrary("host", { type: "queue.start", medley: false }).ok).toBe(false);
      setEnabled(true);
      flush();
      expect(await first(watchLibrary("host"))).toMatchObject({ canStart: true, canMedley: true });
      expect((await first(watchLibrary("guest"))).canStart).toBe(false);
      expect(dispatchLibrary("host", { type: "queue.start", medley: false }).ok).toBe(true);
      expect(dispatchLibrary("host", { type: "queue.start", medley: true }).ok).toBe(true);
      expect(next).toHaveBeenCalledTimes(1);
      expect(medley).toHaveBeenCalledTimes(1);
    } finally {
      dispose();
    }
    flush();
    expect(dispatchLibrary("host", { type: "queue.start", medley: false }).ok).toBe(false);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it("doesn't offer starting without a mic or phone spot, which the TV would refuse", async () => {
    spots = 0;
    const dispose = createRoot((dispose) => {
      useRemoteQueueStart({ loading: () => false, next, medley });
      return dispose;
    });
    try {
      flush();
      expect(await first(watchLibrary("host"))).toMatchObject({ canStart: false, canMedley: false });
      expect(dispatchLibrary("host", { type: "queue.start", medley: false })).toEqual({
        ok: false,
        reason: "unavailable",
      });
      expect(next).not.toHaveBeenCalled();
    } finally {
      dispose();
    }
  });

  it("sends an edited local song's current id, so requests and removing it still work", async () => {
    // Saved before the song's notes changed: same file, older hash.
    const saved: SongRef = { ...localEntry.ref, hash: "old" } as SongRef;
    collectionsStore.toggleFavorite(saved);
    const id = collectionsStore.create("Set", [saved])!;
    flush();
    expect((await first(watchLibrary("host"))).favorites).toEqual(["hash1"]);
    const songs = pageLibrary("host", { source: `playlist:${id}`, query: "", offset: 0, limit: 50, sort: "order" });
    expect(songs?.songs.map((song) => song.songId)).toEqual(["hash1"]);
    expect(dispatchLibrary("host", { type: "playlist.remove", playlist: id, songId: "hash1" }).ok).toBe(true);
    flush();
    expect(collectionsStore.playlist(id)?.songs).toEqual([]);
  });

  it("pages through USDB for lobby members, filtered by the query", () => {
    // Without a sort, USDB's default like on the TV: the most viewed first.
    const popular = catalog.toReversed();
    const first = pageLibrary("guest", { source: "usdb", query: "", offset: 0, limit: 50 });
    expect(first.total).toBe(120);
    expect(first.songs).toHaveLength(50);
    expect(first.sort).toBe("views");
    expect(first.songs[0]).toEqual({
      songId: "usdb:1119",
      title: "Song 119",
      artist: "Band",
      available: true,
      year: 1999,
    });
    const last = pageLibrary("guest", { source: "usdb", query: "", offset: 100, limit: 50 });
    // The last page: fewer songs, and no more after it.
    expect(last.songs.map((song) => song.songId)).toEqual(popular.slice(100).map((entry) => entry.key));
    expect(100 + last.songs.length).toBe(last.total);
    expect(pageLibrary("guest", { source: "usdb", query: "", offset: 200, limit: 50 }).songs).toEqual([]);

    const abba = pageLibrary("guest", { source: "usdb", query: "  abba ", offset: 5, limit: 50 });
    expect(abba.total).toBe(12);
    expect(abba.songs.map((song) => song.title)).toEqual(
      popular
        .filter((entry) => entry.artist === "Abba")
        .slice(5)
        .map((entry) => entry.title),
    );

    usdbOnline = false;
    expect(pageLibrary("guest", { source: "usdb", query: "", offset: 0, limit: 1 }).songs[0]?.available).toBe(false);
    expect(pageLibrary("stranger", { source: "usdb", query: "", offset: 0, limit: 50 })).toEqual({
      total: 0,
      songs: [],
    });
  });

  it("sorts and filters USDB pages like the song select, and lists the filters on the first page", () => {
    const page = (input: Partial<Parameters<typeof pageLibrary>[1]> = {}) =>
      pageLibrary("guest", { source: "usdb", query: "", offset: 0, limit: 50, ...input });

    // Most viewed first.
    expect(page({ sort: "views", limit: 3 }).songs.map((song) => song.title)).toEqual([
      "Song 119",
      "Song 118",
      "Song 117",
    ]);
    // Year, then artist and title: 1970 has Song 0 (Abba), 30, 60 and 90, Abba before Band.
    expect(page({ sort: "year", limit: 4 }).songs.map((song) => song.title)).toEqual([
      "Song 0",
      "Song 30",
      "Song 60",
      "Song 90",
    ]);

    const german = page({ sort: "views", filters: { language: "german" } });
    expect(german.total).toBe(40);
    expect(german.songs.slice(0, 2).map((song) => song.title)).toEqual(["Song 117", "Song 114"]);
    // Filters and search narrow down together, and the total counts what's left.
    const abbaGerman = page({ query: "abba", filters: { language: "German", decade: "1970" }, limit: 2 });
    expect(abbaGerman.songs.map((song) => song.title)).toEqual(["Song 90", "Song 60"]);
    expect(abbaGerman.total).toBe(4);
    // Online songs have no known parts until their chart loads: a type filter finds none.
    expect(page({ filters: { type: "duet" } }).total).toBe(0);

    const fields = page({ filters: { language: "German" } }).fields;
    expect(fields?.map((field) => field.id)).toEqual(["type", "decade", "language"]);
    expect(fields?.find((field) => field.id === "language")).toEqual({
      id: "language",
      label: "sing.filter.language",
      value: "German",
      options: [
        { value: "English", label: "English" },
        { value: "German", label: "German" },
      ],
    });
    expect(fields?.find((field) => field.id === "decade")?.options.map((option) => option.label)).toEqual([
      "1970s",
      "1980s",
      "1990s",
    ]);
    // Only the first page carries them.
    expect(page({ offset: 50 }).fields).toBeUndefined();
  });

  it("pages the local songs with the TV's local sorts and filters, and saved lists in their own order", () => {
    const page = (input: Partial<Parameters<typeof pageLibrary>[1]> = {}) =>
      pageLibrary("guest", { source: "local", query: "", offset: 0, limit: 50, ...input });
    const titles = (input: Partial<Parameters<typeof pageLibrary>[1]> = {}) =>
      page(input).songs.map((song) => song.title);

    // Without a sort, the TV's local default: by artist.
    expect(titles()).toEqual(["Mamma Mia", "Hello", "Help"]);
    expect(titles({ sort: "date" })).toEqual(["Help", "Hello", "Mamma Mia"]);
    expect(titles({ sort: "artist" })).toEqual(["Mamma Mia", "Hello", "Help"]);
    // USDB's sort isn't one the local songs have: their default applies.
    expect(titles({ sort: "views" })).toEqual(["Mamma Mia", "Hello", "Help"]);
    // Ids are hashes, never paths.
    expect(page({ sort: "date" }).songs[0]).toEqual({
      songId: "local0",
      title: "Help",
      artist: "Beatles",
      available: true,
      year: 1965,
    });
    expect(JSON.stringify(page())).not.toContain("/songs/");

    // A comma list counts each genre, and local songs know their parts.
    const pop = page({ sort: "artist", filters: { genre: "pop" } });
    expect(pop.songs.map((song) => song.title)).toEqual(["Mamma Mia", "Hello"]);
    expect(pop.total).toBe(2);
    expect(titles({ filters: { type: "duet" } })).toEqual(["Mamma Mia"]);
    expect(page({ query: "ad", filters: { genre: "Soul" } }).total).toBe(1);
    expect(page().fields?.map((field) => field.id)).toEqual(["type", "decade", "genre"]);
    expect(
      page()
        .fields?.find((field) => field.id === "genre")
        ?.options.map((option) => option.value),
    ).toEqual(["Pop", "Rock", "Soul"]);

    const id = collectionsStore.create("Set", [localEntry.ref])!;
    flush();
    const playlist = pageLibrary("guest", { source: `playlist:${id}`, query: "", offset: 0, limit: 50, sort: "order" });
    expect(playlist.songs.map((song) => song.songId)).toEqual(["hash1"]);
    expect(pageLibrary("stranger", { source: "local", query: "", offset: 0, limit: 50 })).toEqual({
      total: 0,
      songs: [],
    });
  });

  it("sends USDB covers for phones to load, never local paths or other schemes", async () => {
    try {
      usdbEntry.coverUrl = "https://usdb.example/data/cover/42.jpg";
      const id = collectionsStore.create("Covers", [localEntry.ref, usdbRef])!;
      flush();
      const songs = pageLibrary("host", { source: `playlist:${id}`, query: "", offset: 0, limit: 50, sort: "order" });
      expect(songs?.songs.map((song) => song.coverUrl)).toEqual([undefined, "https://usdb.example/data/cover/42.jpg"]);
      usdbEntry.coverUrl = "javascript:alert(1)";
      flush();
      const unsafe = pageLibrary("host", { source: `playlist:${id}`, query: "", offset: 0, limit: 50, sort: "order" });
      expect(unsafe?.songs[1]?.coverUrl).toBeUndefined();
    } finally {
      usdbEntry.coverUrl = null;
    }
  });
});
