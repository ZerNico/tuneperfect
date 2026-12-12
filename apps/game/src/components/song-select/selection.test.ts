import { describe, expect, it } from "vitest";

import { reconcileSelection, type Selection } from "./selection";

type Song = { id: string };
const songs = (...ids: string[]): Song[] => ids.map((id) => ({ id }));
const getId = (song: Song) => song.id;

/** Runs a sequence of result lists through the reconciliation, like the browser's memo does. */
function run(steps: { items: Song[]; requested: string | null; library?: string[] }[]) {
  let previous: Selection<Song> | undefined;
  return steps.map(({ items, requested, library }) => {
    const inLibrary = (id: string) => (library ?? items.map(getId)).includes(id);
    previous = reconcileSelection(previous, items, requested, getId, inLibrary);
    return { id: previous.id, index: previous.index };
  });
}

describe("reconcileSelection", () => {
  it("selects the requested song, or the first one", () => {
    expect(run([{ items: songs("a", "b", "c"), requested: "b" }])).toEqual([{ id: "b", index: 1 }]);
    expect(run([{ items: songs("a", "b"), requested: null }])).toEqual([{ id: "a", index: 0 }]);
    expect(run([{ items: songs("a", "b"), requested: "x" }])).toEqual([{ id: "a", index: 0 }]);
  });

  it("follows its song when the results move around it", () => {
    const [, second] = run([
      { items: songs("a", "b", "c"), requested: "c" },
      { items: songs("c", "b", "a"), requested: "c" },
    ]);
    expect(second).toEqual({ id: "c", index: 0 });
  });

  it("hands the selection to the nearest neighbour when its song leaves the library", () => {
    const [, gone, later] = run([
      { items: songs("a", "b", "c", "d"), requested: "c" },
      { items: songs("a", "b", "d"), requested: "c" },
      // Another change before the browser wrote the fallback back: it stays on the neighbour.
      { items: songs("a", "b", "d", "e"), requested: "c" },
    ]);
    expect(gone).toEqual({ id: "d", index: 2 });
    expect(later).toEqual({ id: "d", index: 2 });
  });

  it("goes to the first result when the search hides its song", () => {
    const [, hidden] = run([
      { items: songs("a", "b", "c"), requested: "c" },
      { items: songs("a", "b"), requested: "c", library: ["a", "b", "c"] },
    ]);
    expect(hidden).toEqual({ id: "a", index: 0 });
  });

  it("keeps the song to come back to while nothing matches", () => {
    const [, empty, back] = run([
      { items: songs("a", "b"), requested: "b" },
      { items: [], requested: "b", library: ["a", "b"] },
      { items: songs("a", "b"), requested: "b" },
    ]);
    expect(empty).toEqual({ id: "b", index: -1 });
    expect(back).toEqual({ id: "b", index: 1 });
  });

  it("lets a new request win over the fallback", () => {
    const [, , picked] = run([
      { items: songs("a", "b", "c"), requested: "b" },
      { items: songs("a", "c"), requested: "b" },
      { items: songs("a", "c"), requested: "a" },
    ]);
    expect(picked).toEqual({ id: "a", index: 0 });
  });
});
