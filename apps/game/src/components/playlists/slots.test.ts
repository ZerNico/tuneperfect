import { describe, expect, it } from "vitest";

import { type LibraryEntry, type Playlist, songKey, type SongRef } from "~/lib/library/types";

import { pickChange, playableRefs, playlistSlots, sameSlot } from "./slots";

const track = { title: "Midnight", artist: "The Band" };
const local: SongRef = { ...track, source: "local", txtPath: "old/song.txt", hash: "live" };
const moved: SongRef = { ...local, txtPath: "new/song.txt" };
const missing: SongRef = { ...local, txtPath: "offline/song.txt", hash: "acoustic" };
const version = (songId: number): SongRef => ({ ...track, source: "usdb", songId });
const playlist: Playlist = { id: "live", name: "Live", songs: [local, missing, version(1), version(2)] };
const catalog = {
  resolve(saved: SongRef): LibraryEntry | undefined {
    if (saved === missing) return;
    const ref = saved === local ? moved : saved;
    return { ...track, ref, key: songKey(ref), coverUrl: null };
  },
  playable: (entry: LibraryEntry) => entry.key !== "usdb:1",
};

describe("playlist editor", () => {
  it("keeps missing and failed versions in their original slots while singing only available versions", () => {
    const slots = playlistSlots(playlist, catalog);
    expect(slots.filter((slot) => !slot.available).map((slot) => [slot.index, slot.ref])).toEqual([
      [1, missing],
      [2, version(1)],
    ]);
    expect(playableRefs(slots)).toEqual([moved, version(2)]);
    expect(playlist.songs).toEqual([local, missing, version(1), version(2)]);
  });

  it("keeps offline playlists editable even when there is nothing to sing", () => {
    const slots = playlistSlots(playlist, { ...catalog, playable: () => false });
    expect(slots.map((slot) => slot.ref)).toEqual(playlist.songs);
    expect(playableRefs(slots)).toEqual([]);
  });

  it("targets the saved slot, not the filtered row or another chart of the same song", () => {
    const target = playlistSlots(playlist, catalog).filter((slot) => !slot.available)[1]!;
    expect(target.index).toBe(2);
    expect(sameSlot({ ...playlist, name: "Renamed" }, target)).toBe(true);
    expect(sameSlot({ ...playlist, songs: [local, missing, version(2), version(1)] }, target)).toBe(false);
    expect(sameSlot({ ...playlist, songs: [local, missing] }, target)).toBe(false);
    expect(sameSlot(undefined, target)).toBe(false);
  });

  it("saving to a playlist does what the row offered, and nothing when a phone already did it", () => {
    expect(pickChange(false, -1)).toBe("add");
    expect(pickChange(true, 2)).toBe("remove");
    // Offered Add, but a phone added it meanwhile. Offered Remove, but a phone removed it.
    expect(pickChange(false, 0)).toBeUndefined();
    expect(pickChange(true, -1)).toBeUndefined();
  });
});
