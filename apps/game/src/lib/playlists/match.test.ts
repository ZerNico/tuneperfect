import { describe, expect, it } from "vitest";

import { parseM3u, parseUpl, resolveEntryPath } from "./formats";
import { type MatchCandidate, matchEntries, uniquePlaylistName } from "./match";

const local = (txtPath: string, artist: string, title: string): MatchCandidate => ({
  ref: { source: "local", txtPath, hash: `h-${txtPath}`, artist, title },
  artist,
  title,
  local: { txtPath, songDir: txtPath.slice(0, txtPath.lastIndexOf("/")) },
});
const usdb = (songId: number, artist: string, title: string): MatchCandidate => ({
  ref: { source: "usdb", songId, artist, title },
  artist,
  title,
});

const library = {
  local: [
    local("/Songs/Queen - Bohemian Rhapsody/song.txt", "Queen", "Bohemian Rhapsody"),
    local("/Songs/ABBA - Dancing Queen/ABBA - Dancing Queen.txt", "ABBA", "Dancing Queen"),
    local("/Songs/Die Ärzte - Männer/x.txt", "Die Ärzte", "Männer"),
  ],
  usdb: [usdb(7, "Queen", "Bohemian Rhapsody"), usdb(9, "Oasis", "Wonderwall")],
};

describe("matchEntries", () => {
  it("matches .upl songs locally first, then on USDB, ignoring case and spacing", () => {
    const { songs } = parseUpl(
      "queen : BOHEMIAN RHAPSODY\nOasis:Wonderwall\n Die Ärzte  :  Männer\nNobody : Nothing\n",
    );
    const result = matchEntries(
      songs.map((song) => ({ song })),
      library,
    );
    expect(result.found).toEqual([library.local[0]!.ref, library.usdb[1]!.ref, library.local[2]!.ref]);
    expect(result.missing).toEqual([{ artist: "Nobody", title: "Nothing" }]);
  });

  it("matches composed and decomposed umlauts", () => {
    const result = matchEntries([{ song: { artist: "Die Ärzte", title: "Männer" } }], library);
    expect(result.found).toEqual([library.local[2]!.ref]);
  });

  it("matches M3U paths exactly, by folder, ignoring case, then by EXTINF", () => {
    const text = [
      "#EXTM3U",
      "../Songs/Queen - Bohemian Rhapsody/song.txt",
      "/Songs/ABBA - Dancing Queen/audio.mp3",
      "/songs/die ärzte - männer/x.txt",
      "/Songs/ABBA - Dancing Queen",
      "#EXTINF:-1,Oasis - Wonderwall",
      "/elsewhere/wonderwall.txt",
      "/elsewhere/Missing Artist - Missing Song/song.txt",
    ].join("\n");
    const entries = parseM3u(text).map((entry) => ({
      path: resolveEntryPath(entry.path, "/Lists/party.m3u"),
      song: entry.song,
    }));
    const result = matchEntries(entries, library);
    expect(result.found).toEqual([
      library.local[0]!.ref,
      library.local[1]!.ref,
      library.local[2]!.ref,
      library.local[1]!.ref,
      library.usdb[1]!.ref,
    ]);
    expect(result.missing).toEqual([{ artist: "", title: "Missing Artist - Missing Song" }]);
  });

  it("uses a folder holding several songs only through EXTINF", () => {
    const flat = {
      local: [local("/s/flat/Song.txt", "X", "Song"), local("/s/flat/Other.txt", "Y", "Other")],
      usdb: [],
    };
    const entries = parseM3u("#EXTM3U\n#EXTINF:-1,Y - Other\n/s/flat/Other.mp3\n/s/flat/Unknown.mp3\n").map(
      (entry) => ({ path: entry.path, song: entry.song }),
    );
    const result = matchEntries(entries, flat);
    expect(result.found).toEqual([flat.local[1]!.ref]);
    expect(result.missing).toHaveLength(1);
  });

  it("finds nothing in an empty library", () => {
    const result = matchEntries([{ song: { artist: "A", title: "B" } }], { local: [], usdb: [] });
    expect(result).toEqual({ found: [], missing: [{ artist: "A", title: "B" }] });
  });
});

describe("uniquePlaylistName", () => {
  it("keeps a free name and numbers a taken one", () => {
    expect(uniquePlaylistName("  Party  ", ["Road Trip"], 50)).toBe("Party");
    expect(uniquePlaylistName("Party", ["party", "Party (2)"], 50)).toBe("Party (3)");
  });

  it("stays within the length limit", () => {
    const long = "x".repeat(60);
    expect(uniquePlaylistName(long, [], 50)).toHaveLength(50);
    const taken = "x".repeat(50);
    expect(uniquePlaylistName(long, [taken], 50)).toBe(`${"x".repeat(46)} (2)`);
  });
});
