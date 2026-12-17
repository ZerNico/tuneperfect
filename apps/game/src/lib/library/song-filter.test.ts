import { describe, expect, it, vi } from "vitest";

import { DEFAULT_FILTERS, type SongFilters, type SongLike } from "~/hooks/use-song-filter";

import {
  filterFields,
  filterPredicates,
  filterValue,
  matchAll,
  poolSorts,
  sortSongs,
  withFilterValue,
} from "./song-filter";

vi.mock("~/lib/i18n", () => ({ t: (key: string) => key }));

const solo: SongLike = {
  artist: "Abba",
  title: "Waterloo",
  year: 1974,
  genre: "Pop",
  language: "English",
  voiceCount: 1,
};
const duet: SongLike = { artist: "Queen", title: "Under Pressure", year: 1981, genre: "Rock, Pop", voiceCount: 2 };
/** An online song: its parts are only known once its chart loaded. */
const unknown: SongLike = { artist: "Nena", title: "99 Luftballons", year: 1983, language: "Deutsch" };
const songs = [solo, duet, unknown];

const matching = (filters: Partial<SongFilters>, voiceCount?: (song: SongLike) => number | null | undefined) =>
  matchAll(songs, filterPredicates({ ...DEFAULT_FILTERS, ...filters }, voiceCount));

describe("poolSorts", () => {
  it("defaults USDB to views, saved orders to their own order and the rest to artist", () => {
    expect(poolSorts("usdb")).toEqual(["views", "artist", "title", "year"]);
    expect(poolSorts("recent")).toEqual(["order", "artist", "title", "year"]);
    expect(poolSorts("playlist:abc")).toEqual(["order", "artist", "title", "year"]);
    for (const pool of ["local", "mixed", "favorites"] as const)
      expect(poolSorts(pool)).toEqual(["artist", "title", "year", "date"]);
  });

  it("keeps a saved list as it is in its own order", () => {
    expect(sortSongs(songs, "order")).toBe(songs);
    expect(sortSongs(songs, "year").map((song) => song.title)).toEqual([
      "Waterloo",
      "Under Pressure",
      "99 Luftballons",
    ]);
  });
});

describe("filterPredicates", () => {
  it("has no test while every filter is off", () => {
    expect(filterPredicates(DEFAULT_FILTERS)).toEqual([]);
    expect(matching({})).toBe(songs);
  });

  it("leaves songs with an unknown voice count out of both solo and duet", () => {
    expect(matching({ type: "solo" })).toEqual([solo]);
    expect(matching({ type: "duet" })).toEqual([duet]);
  });

  it("asks for the voice count when given, for online songs learned later", () => {
    const count = (song: SongLike) => (song === unknown ? 2 : song.voiceCount);
    expect(matching({ type: "duet" }, count)).toEqual([duet, unknown]);
    expect(matching({ type: "solo" }, () => null)).toEqual([]);
  });

  it("matches decades and single values of comma lists, ignoring case and accents", () => {
    expect(matching({ decade: 1980 })).toEqual([duet, unknown]);
    expect(matching({ genre: "pop" })).toEqual([solo, duet]);
    expect(matching({ language: "DÉUTSCH" })).toEqual([unknown]);
    expect(matching({ genre: "Pop", decade: 1970 })).toEqual([solo]);
  });
});

describe("filterFields", () => {
  it("always offers the type, the others only with values", () => {
    const fields = filterFields([solo, duet]);
    expect(fields.map((field) => field.id)).toEqual(["type", "decade", "genre", "language"]);
    expect(fields[0]).toEqual({
      id: "type",
      label: "sing.filter.type",
      options: [
        { value: "solo", label: "sing.filter.solo" },
        { value: "duet", label: "sing.filter.duet" },
      ],
    });
    expect(fields[1]!.options).toEqual([
      { value: "1970", label: "1970s" },
      { value: "1980", label: "1980s" },
    ]);
    expect(filterFields([{ artist: "A", title: "B" }]).map((field) => field.id)).toEqual(["type"]);
  });
});

describe("filter values", () => {
  it("round-trip through their string form, off as null", () => {
    expect(filterValue(DEFAULT_FILTERS, "type")).toBeNull();
    expect(filterValue(DEFAULT_FILTERS, "decade")).toBeNull();
    const filters = withFilterValue(withFilterValue(DEFAULT_FILTERS, "decade", "1980"), "type", "duet");
    expect(filters).toEqual({ ...DEFAULT_FILTERS, decade: 1980, type: "duet" });
    expect(filterValue(filters, "decade")).toBe("1980");
    expect(withFilterValue(filters, "type", null).type).toBe("all");
  });
});
