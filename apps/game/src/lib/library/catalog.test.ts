import { describe, expect, it } from "vitest";

import type { LocalSong } from "~/lib/ultrastar/song";

import { groupVersions } from "./catalog";
import type { LibraryEntry } from "./types";

const local = (hash: string, artist: string, title: string): LibraryEntry => ({
  key: `local:${hash}`,
  ref: { source: "local", txtPath: hash, hash, artist, title },
  artist,
  title,
  coverUrl: null,
  local: {} as LocalSong,
});
const online = (songId: number, artist: string, title: string): LibraryEntry => ({
  key: `usdb:${songId}`,
  ref: { source: "usdb", songId, artist, title },
  artist,
  title,
  coverUrl: null,
});

describe("groupVersions", () => {
  it("shows one song per exact artist and title, the local version first", () => {
    const first = online(1, "Queen", "Bohemian Rhapsody");
    const mine = local("a", " queen", "Bohemian Rhapsody ");
    const second = online(2, "QUEEN", "bohemian rhapsody");
    const other = online(3, "Queen", "Bohemian Rhapsody (Live)");
    const { visible, versions } = groupVersions([first, mine, second, other]);
    expect(visible).toEqual([mine, other]);
    expect(versions.get(mine.key)).toEqual([first, mine, second]);
    expect(versions.has(other.key)).toBe(false);
  });

  it("keeps the first version when none is local, and matches composed and decomposed accents", () => {
    const composed = online(1, "Beyoncé", "Halo");
    const decomposed = online(2, "Beyoncé", "Halo");
    const { visible, versions } = groupVersions([composed, decomposed]);
    expect(visible).toEqual([composed]);
    expect(versions.get(composed.key)).toEqual([composed, decomposed]);
  });

  it("never merges songs that only share a title", () => {
    const songs = [online(1, "Abba", "Waterloo"), online(2, "Other", "Waterloo")];
    expect(groupVersions(songs)).toEqual({ visible: songs, versions: new Map() });
  });
});
