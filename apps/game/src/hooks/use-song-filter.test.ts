import { createRoot, createSignal, flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createSongSearchIndex,
  DEFAULT_FILTERS,
  searchSongIds,
  updateSongSearchIndex,
  useSongFilter,
} from "./use-song-filter";

// The search pulls in i18n, whose settings store talks to the main process on import.
vi.mock("~/lib/native/client", () => ({
  native: new Proxy({}, { get: () => new Proxy(() => Promise.resolve(), { get: () => () => Promise.resolve() }) }),
}));

const songs = [
  { id: "1", artist: "Queen", title: "Bohemian Rhapsody", genre: "Rock" },
  { id: "2", artist: "Queen", title: "Don't Stop Me Now", genre: "Rock" },
  { id: "3", artist: "Bohemian Betyars", title: "Something", genre: "Folk" },
  { id: "4", artist: "Joost", title: "Europapa", genre: "Pop" },
  { id: "5", artist: "Beyoncé", title: "Halo", genre: "Pop" },
];
const index = createSongSearchIndex(songs, "id");
const search = (query: string, scope: Parameters<typeof searchSongIds>[2] = "all") =>
  [...searchSongIds(index, query, scope)].toSorted();

describe("searchSongIds", () => {
  it("needs every word to match, in any field", () => {
    expect(search("queen bohemian")).toEqual(["1"]);
    expect(search("bohemian")).toEqual(["1", "3"]);
    expect(search("queen rock")).toEqual(["1", "2"]);
  });

  it("matches the word being typed as a prefix", () => {
    expect(search("queen boh")).toEqual(["1"]);
  });

  it("tolerates small typos and ignores accents", () => {
    expect(search("europpa")).toEqual(["4"]);
    expect(search("beyonce")).toEqual(["5"]);
  });

  it("treats words with apostrophes as one word", () => {
    expect(search("dont stop")).toEqual(["2"]);
    expect(search("don't stop")).toEqual(["2"]);
    expect(search("don’t")).toEqual(["2"]);
  });

  it("only searches the chosen field", () => {
    expect(search("bohemian", "title")).toEqual(["1"]);
    expect(search("bohemian", "artist")).toEqual(["3"]);
  });
});

describe("updateSongSearchIndex", () => {
  it("ends up finding what a fresh index over the new songs would", () => {
    const [queen, dontStop, betyars, europapa, halo] = songs;
    const before = [queen!, dontStop!, betyars!, europapa!];
    const index = createSongSearchIndex(before, "id");
    // Halo is added, Europapa removed and "Don't Stop Me Now" edited (a new object, same id).
    const edited = { ...dontStop!, title: "Bicycle Race" };
    const after = [queen!, edited, betyars!, halo!];
    updateSongSearchIndex(index, before, after);

    const fresh = createSongSearchIndex(after, "id");
    for (const query of ["queen", "halo", "europapa", "stop", "bicycle", "bohemian"]) {
      expect([...searchSongIds(index, query, "all")].toSorted()).toEqual(
        [...searchSongIds(fresh, query, "all")].toSorted(),
      );
    }
    expect([...searchSongIds(index, "bicycle", "all")]).toEqual(["2"]);
    expect(searchSongIds(index, "europapa", "all").size).toBe(0);
    expect(index.documentCount).toBe(4);
  });
});

describe("useSongFilter", () => {
  let dispose = () => {};
  afterEach(() => {
    dispose();
    vi.useRealTimers();
  });

  function setup(library: typeof songs, query = "") {
    vi.useFakeTimers();
    const [searchQuery, setSearchQuery] = createSignal(query);
    const results = createRoot((d) => {
      dispose = d;
      return useSongFilter({
        items: () => library,
        getId: (song) => song.id,
        searchKeys: (query, scope) => searchSongIds(createSongSearchIndex(library, "id"), query, scope),
        sortOption: () => "artist",
        searchQuery,
        searchFieldScope: () => "all",
        filters: () => DEFAULT_FILTERS,
      });
    });
    const type = (value: string) => {
      setSearchQuery(value);
      flush();
    };
    const ids = () => {
      flush();
      return results()
        .map((song) => song.id)
        .toSorted();
    };
    return { type, ids };
  }

  it("starts from the current query", () => {
    const { ids } = setup(songs, "queen");
    expect(ids()).toEqual(["1", "2"]);
  });

  it("searches a small library right away", () => {
    const { type, ids } = setup(songs);
    type("halo");
    expect(ids()).toEqual(["5"]);
  });

  it("waits for a pause in typing in a large library, but clears at once", () => {
    const many = Array.from({ length: 1001 }, (_, index) => ({
      id: `band-${index}`,
      artist: "Band",
      title: `Song ${index}`,
      genre: "Rock",
    }));
    const library = [...many, ...songs];
    const { type, ids } = setup(library);

    type("halo");
    expect(ids()).toHaveLength(library.length);
    vi.advanceTimersByTime(500);
    expect(ids()).toEqual(["5"]);

    type("");
    expect(ids()).toHaveLength(library.length);
  });
});
