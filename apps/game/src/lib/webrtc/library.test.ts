import type { RequestMode } from "@tuneperfect/webrtc/contracts/game";
import { createRoot, createSignal, flush } from "solid-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { libraryEntry } from "~/lib/library/catalog";
import type { LibraryEntry, SongRef } from "~/lib/library/types";
import { useRemoteQueueStart } from "~/lib/queue/remote-start";
import type { LocalSong } from "~/lib/ultrastar/song";
import { collectionsStore, initializeCollections } from "~/stores/collections";

import { dispatchLibrary, pageLibrary, watchLibrary, watchLibrarySongs } from "./library";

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
/** USDB's catalog: 120 songs, every tenth one by Abba. */
const catalog: LibraryEntry[] = Array.from({ length: 120 }, (_, i) => {
  const artist = i % 10 ? "Band" : "Abba";
  const ref: SongRef = { source: "usdb", songId: 1000 + i, title: `Song ${i}`, artist };
  return { key: `usdb:${1000 + i}`, ref, title: ref.title, artist, coverUrl: null, year: 1970 + (i % 30) };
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
    entries: () => [localEntry],
    search: (source: string, query: string) =>
      source === "usdb" ? catalog.filter((entry) => entry.artist.toLowerCase().includes(query.toLowerCase())) : [],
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
    expect(party).toMatchObject({ name: "Party", count: 2 });
    const songs = await first(watchLibrarySongs("guest", party.id));
    expect(songs?.songs).toEqual([
      { songId: "hash1", title: "Local", artist: "Artist", available: true },
      { songId: "usdb:42", title: "Online", artist: "Band", available: true },
    ]);
    expect(JSON.stringify(songs)).not.toContain("/secret/");
    expect(await first(watchLibrarySongs("guest", "playlist:gone"))).toBeNull();
    expect(await first(watchLibrarySongs("stranger", party.id))).toBeNull();

    const actions = [
      { type: "favorite", songId: "hash1", favorite: true },
      { type: "playlist.add", playlist: party.id.slice(9), songId: "hash1" },
      { type: "playlist.remove", playlist: party.id.slice(9), songId: "hash1" },
      { type: "playlist.create", name: "Mine" },
      { type: "playlist.queue", playlist: party.id.slice(9) },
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
    const songs = await first(watchLibrarySongs("host", "favorites"));
    expect(songs?.songs.map((song) => [song.songId, song.available])).toEqual([
      ["usdb:42", false],
      ["usdb:7", false],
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
      useRemoteQueueStart({ enabled: () => true, loading: () => false, next, medley });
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
    const songs = await first(watchLibrarySongs("host", `playlist:${id}`));
    expect(songs?.songs.map((song) => song.songId)).toEqual(["hash1"]);
    expect(dispatchLibrary("host", { type: "playlist.remove", playlist: id, songId: "hash1" }).ok).toBe(true);
    flush();
    expect(collectionsStore.playlist(id)?.songs).toEqual([]);
  });

  it("pages through USDB for lobby members, filtered by the query", () => {
    const first = pageLibrary("guest", { source: "usdb", query: "", offset: 0, limit: 50 });
    expect(first.total).toBe(120);
    expect(first.songs).toHaveLength(50);
    expect(first.songs[0]).toEqual({
      songId: "usdb:1000",
      title: "Song 0",
      artist: "Abba",
      available: true,
      year: 1970,
    });
    const last = pageLibrary("guest", { source: "usdb", query: "", offset: 100, limit: 50 });
    // The last page: fewer songs, and no more after it.
    expect(last.songs.map((song) => song.songId)).toEqual(catalog.slice(100).map((entry) => entry.key));
    expect(100 + last.songs.length).toBe(last.total);
    expect(pageLibrary("guest", { source: "usdb", query: "", offset: 200, limit: 50 }).songs).toEqual([]);

    const abba = pageLibrary("guest", { source: "usdb", query: "  abba ", offset: 5, limit: 50 });
    expect(abba.total).toBe(12);
    expect(abba.songs.map((song) => song.title)).toEqual([
      "Song 50",
      "Song 60",
      "Song 70",
      "Song 80",
      "Song 90",
      "Song 100",
      "Song 110",
    ]);

    usdbOnline = false;
    expect(pageLibrary("guest", { source: "usdb", query: "", offset: 0, limit: 1 }).songs[0]?.available).toBe(false);
    expect(pageLibrary("stranger", { source: "usdb", query: "", offset: 0, limit: 50 })).toEqual({
      total: 0,
      songs: [],
    });
  });

  it("sends USDB covers for phones to load, never local paths or other schemes", async () => {
    try {
      usdbEntry.coverUrl = "https://usdb.example/data/cover/42.jpg";
      const id = collectionsStore.create("Covers", [localEntry.ref, usdbRef])!;
      flush();
      const songs = await first(watchLibrarySongs("host", `playlist:${id}`));
      expect(songs?.songs.map((song) => song.coverUrl)).toEqual([undefined, "https://usdb.example/data/cover/42.jpg"]);
      usdbEntry.coverUrl = "javascript:alert(1)";
      flush();
      const unsafe = await first(watchLibrarySongs("host", `playlist:${id}`));
      expect(unsafe?.songs[1]?.coverUrl).toBeUndefined();
    } finally {
      usdbEntry.coverUrl = null;
    }
  });
});
