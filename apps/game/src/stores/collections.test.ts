import { flush, createSignal } from "solid-js";
import { describe, expect, it, vi } from "vitest";

import { groupVersions, libraryEntry, reference, resolveCollection } from "~/lib/library/catalog";
import type { SongRef } from "~/lib/library/types";
import type { UsdbSearchEntry } from "~/lib/native/types.gen";
import type { LocalSong } from "~/lib/ultrastar/song";

const [songs, setSongs] = createSignal<LocalSong[]>([]);
const write = vi.fn(async (_input: { file: string; data: unknown }) => {});
vi.mock("./songs", () => ({ songsStore: { songs } }));
vi.mock("~/lib/native/client", () => ({ native: { store: { read: async () => null, write } } }));
const { collectionsStore: lists, localLibrary, initializeCollections } = await import("./collections");
const text = { title: "Home", artist: "Artist" };
const file = (txtPath: string, hash: string) =>
  ({ ...text, txtPath, hash, voiceCount: 1, notes: new Uint8Array(20) }) as LocalSong;
const remote = (songId: number): SongRef => ({ ...text, source: "usdb", songId });

describe("saved collections", () => {
  it("keeps distinct versions grouped only for browsing and stores references, not chart data", async () => {
    await initializeCollections();
    flush();
    const local = libraryEntry(file("/music/song.txt", "12"));
    const online = libraryEntry({ ...text, songId: 12 } as UsdbSearchEntry);
    const grouped = groupVersions([local, online]);
    expect(grouped.visible).toEqual([local]);
    expect(grouped.versions.get(local.key)).toEqual([local, online]);
    const id = lists.create("  Friday Night ", [local.ref, online.ref, local.ref])!;
    flush();
    expect(lists.playlist(id)?.songs).toEqual([local.ref, remote(12)]);
    expect(lists.create("friday night")).toBeUndefined();
    expect(lists.create("   ")).toBeUndefined();
    expect(JSON.stringify(write.mock.calls.at(-1))).not.toContain('"notes"');
    expect(write.mock.calls.at(-1)?.[0].file).toBe("collections.json");
  });

  it("keeps a skipped sync local without overwriting the saved pool until the next explicit choice", async () => {
    await initializeCollections();
    lists.setPool("usdb");
    flush();
    const saves = write.mock.calls.length;
    lists.browseLocal();
    flush();
    expect(lists.pool()).toBe("local");
    expect(write.mock.calls).toHaveLength(saves);
    lists.setPool("usdb");
    flush();
    expect(lists.pool()).toBe("usdb");
    expect(lists.skippedSync()).toBe(false);
    lists.setPool("mixed");
    flush();
  });

  it("preserves missing songs and recognizes edits by path and moves by hash", () => {
    const before = file("/old", "123");
    setSongs([before]);
    flush();
    const ref = reference(before);
    if (ref.source !== "local") throw Error("Expected a local reference");
    const id = lists.create("Test moves", [ref])!;
    lists.toggleFavorite(ref);
    flush();
    const edited = file("/old", "456");
    setSongs([edited]);
    flush();
    expect(lists.favorite(reference(edited))).toBe(true);
    setSongs([]);
    flush();
    expect(lists.playlist(id)?.songs).toEqual([ref]);
    expect(localLibrary().resolve(ref)).toBeUndefined();
    const moved = file("/new", "123");
    setSongs([moved]);
    flush();
    expect(lists.favorite(reference(moved))).toBe(true);
    lists.add(id, [reference(moved)]);
    flush();
    expect(lists.playlist(id)?.songs).toHaveLength(1);
    lists.toggleFavorite(reference(moved));
    flush();
    expect(lists.favorite(ref)).toBe(false);
  });

  it("only replaces the chosen slot and keeps list order after moving, renaming or deleting", () => {
    const id = lists.create("Road trip", [remote(1), remote(2)])!;
    flush();
    lists.setPool(`playlist:${id}`);
    lists.add(id, [remote(2), remote(3), remote(3)]);
    flush();
    lists.move(id, 2, 0);
    flush();
    expect(lists.playlist(id)?.songs).toEqual([remote(3), remote(1), remote(2)]);
    expect(lists.replace(id, 1, remote(2))).toBe(false);
    expect(lists.replace(id, 1, remote(4))).toBe(true);
    flush();
    expect(lists.rename(id, "Holiday")).toBe(true);
    lists.removeAt(id, 2);
    flush();
    expect(lists.playlist(id)).toEqual({ id, name: "Holiday", songs: [remote(3), remote(4)] });
    lists.remove(id);
    flush();
    expect(lists.pool()).toBe("mixed");
  });

  it("replaces a missing local chart with a USDB version without keeping a stale path", () => {
    const id = lists.create("Replace one", [reference(file("/gone.txt", "old"))])!;
    flush();
    const before = lists.playlist(id)!;
    expect(lists.replace(id, 0, remote(55))).toBe(true);
    flush();
    expect(lists.playlist(id)?.songs).toEqual([remote(55)]);
    expect(before.songs[0]?.source).toBe("local");
  });

  it("deduplicates entries that resolve to the same chart without reordering a saved list", () => {
    const entry = libraryEntry(file("a", "h"));
    const other = libraryEntry(file("b", "z"));
    expect(
      resolveCollection([remote(1), remote(2), remote(3)], (ref) =>
        ref.source === "usdb" && ref.songId === 2 ? other : entry,
      ),
    ).toEqual([entry, other]);
  });
});
