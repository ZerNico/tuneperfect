import { createRoot, createSignal, flush } from "solid-js";
import { describe, expect, it } from "vitest";

import { adjacentArtist, createResultSelection, pageIndex } from "./selection";

type Song = { id: string };
const songs = (...ids: string[]): Song[] => ids.map((id) => ({ id }));
const getId = (song: Song) => song.id;

function browser(ids: string[], initial: string | null = null) {
  return createRoot((dispose) => {
    const [items, setItems] = createSignal(songs(...ids));
    let library = ids;
    const { selection, select } = createResultSelection(items, initial, getId, (id) => library.includes(id));
    const current = () => {
      flush();
      const { id, index } = selection();
      return { id, index };
    };
    return {
      current,
      pick(index: number) {
        select(index);
        return current();
      },
      show(results: string[], all = results) {
        library = all;
        setItems(songs(...results));
        return current();
      },
      dispose,
    };
  });
}

describe("song selection", () => {
  it("jumps to the first song of the neighbouring artist in the displayed order", () => {
    const items = ["Queen", "QUEEN", "Beyoncé", "Beyonce", "ABBA"].map((artist) => ({ artist }));
    expect(adjacentArtist(items, 0, 1)).toBe(2);
    expect(adjacentArtist(items, 3, -1)).toBe(0);
    expect(adjacentArtist(items, 4, -1)).toBe(2);
    expect(adjacentArtist(items, 4, 1)).toBe(4);
    expect(adjacentArtist([], -1, 1)).toBe(-1);
  });

  it("pages by visible slots and stops at partial pages without wrapping", () => {
    expect(pageIndex(1, 50, 20, 1)).toBe(21);
    expect(pageIndex(21, 50, 20, -1)).toBe(1);
    expect(pageIndex(6, 12, 8, 1)).toBe(11);
    expect(pageIndex(3, 12, 8, -1)).toBe(0);
    expect(pageIndex(-1, 0, 8, 1)).toBe(-1);
  });

  it("selects the remembered song, or the first one", () => {
    for (const id of ["b", null, "x"]) {
      const view = browser(["a", "b"], id);
      expect(view.current()).toEqual(id === "b" ? { id: "b", index: 1 } : { id: "a", index: 0 });
      view.dispose();
    }
  });

  it("follows its song when the results move around it", () => {
    const view = browser(["a", "b", "c"], "c");
    expect(view.show(["c", "b", "a"])).toEqual({ id: "c", index: 0 });
    view.dispose();
  });

  it("hands the selection to the nearest neighbour when its song leaves the library", () => {
    const view = browser(["a", "b", "c", "d"], "c");
    view.current();
    expect(view.show(["a", "b", "d"])).toEqual({ id: "d", index: 2 });
    expect(view.show(["a", "b", "d", "e"])).toEqual({ id: "d", index: 2 });
    view.dispose();
  });

  it("goes to the first result when the search hides its song", () => {
    const all = ["a", "b", "c"];
    const view = browser(all, "c");
    view.current();
    expect(view.show(["a", "b"], all)).toEqual({ id: "a", index: 0 });
    view.dispose();
  });

  it("keeps the song to come back to while nothing matches", () => {
    const all = ["a", "b"];
    const view = browser(all, "b");
    expect(view.show([], all)).toEqual({ id: "b", index: -1 });
    expect(view.show(all)).toEqual({ id: "b", index: 1 });
    view.dispose();
  });

  it("lets the player pick the same song again immediately after clearing a search", () => {
    const all = ["a", "b", "c"];
    const view = browser(all);
    expect(view.pick(1)).toEqual({ id: "b", index: 1 });
    expect(view.show(["a"], all)).toEqual({ id: "a", index: 0 });
    expect(view.show(all)).toEqual({ id: "a", index: 0 });
    expect(view.pick(1)).toEqual({ id: "b", index: 1 });
    view.dispose();
  });
});
