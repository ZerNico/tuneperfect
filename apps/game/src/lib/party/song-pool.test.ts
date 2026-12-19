import { describe, expect, it, vi } from "vitest";

import { libraryEntry } from "~/lib/library/catalog";
import type { LibraryEntry } from "~/lib/library/types";
import type { UsdbSearchEntry } from "~/lib/native/types.gen";
import type { LocalSong, UsdbSong } from "~/lib/ultrastar/song";
import { duetSong, freestyle, practiceSong, voice } from "~/test/songs";

import { boardDrawSize, drawPartySongs, partyCandidates, versusDrawSize } from "./song-pool";

const local = (hash: string, extra?: Partial<LocalSong>) =>
  libraryEntry({ ...practiceSong, txtPath: hash, audioUrl: "song.mp3", hash, voiceCount: 1, ...extra } as LocalSong);
const remote = (songId: number) => libraryEntry({ songId, title: "Title", artist: "Artist" } as UsdbSearchEntry);
const chart = (songId: number, extra?: Partial<UsdbSong>) =>
  ({ ...practiceSong, songId, hash: String(songId), audioYoutubeId: "audio", ...extra }) as UsdbSong;
const ok = () => true;
const signal = new AbortController().signal;

describe("party song draw", () => {
  it("filters unusable files, duplicate local charts and known failures without opening remote charts", async () => {
    const entries = [
      local("a"),
      local("a", { txtPath: "copy" }),
      local("b", { voiceCount: 2 }),
      local("c", { audioUrl: null }),
      local("d", { voices: [voice([freestyle(0, 1)])] }),
      remote(1),
    ];
    const load = vi.fn();
    const candidates = partyCandidates(entries, (entry) => !!entry.local);
    expect(await drawPartySongs(candidates, 10, load, signal)).toEqual([entries[0]?.local]);
    expect(load).not.toHaveBeenCalled();
  });

  it("allows a USDB-only board and skips failed requests, duets, unplayable media and duplicates", async () => {
    const candidates = partyCandidates([1, 1, 2, 3, 4, 5, 6].map(remote), ok);
    const load = vi.fn(async (entry: LibraryEntry) => {
      const id = entry.online!.songId;
      if (id === 2) throw new Error("Unavailable");
      if (id === 3) return chart(id, { voices: duetSong.voices });
      if (id === 4) return chart(id, { audioYoutubeId: null });
      if (id === 5) return chart(id, { hash: "1" });
      return chart(id);
    });
    const songs = await drawPartySongs(candidates, boardDrawSize(3), load, signal, ["6"]);
    expect(songs.map((song) => song.hash)).toEqual(["1"]);
    expect(load).toHaveBeenCalledTimes(6);
  });

  it("keeps local songs in a mix and de-duplicates matching USDB charts by hash", async () => {
    const candidates = partyCandidates([local("1"), remote(1), remote(2)], ok);
    const songs = await drawPartySongs(candidates, 4, async (entry) => chart(entry.online!.songId), signal);
    expect(songs.map((song) => song.hash)).toEqual(["1", "2"]);
    expect(songs[0]).toBe(candidates.local[0]);
  });

  it("bounds remote work even if every chart fails and cancels between batches", async () => {
    const candidates = partyCandidates(
      Array.from({ length: 10_000 }, (_, i) => remote(i)),
      ok,
    );
    const count = versusDrawSize(20, 15);
    expect(count).toBeLessThanOrEqual(20);
    const load = vi.fn(async () => {
      throw new Error("Unavailable");
    });
    expect(await drawPartySongs(candidates, count, load, signal)).toEqual([]);
    expect(load).toHaveBeenCalledTimes(6);
    const controller = new AbortController();
    const slow = vi.fn(async (entry: LibraryEntry) => chart(entry.online!.songId));
    const drawing = drawPartySongs(candidates, count, slow, controller.signal);
    controller.abort();
    expect(await drawing).toEqual([]);
    expect(slow.mock.calls.length).toBeLessThanOrEqual(3);
  });
});
