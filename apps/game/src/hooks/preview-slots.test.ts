import { createRoot, createSignal, flush } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createPreviewSlots } from "./preview-slots";

type Song = { id: string };
const song = (id: string): Song => ({ id });

describe("createPreviewSlots", () => {
  let dispose: () => void;

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    dispose();
    vi.useRealTimers();
  });

  function setup(initial: Song | null = null) {
    const [selected, setSelected] = createSignal<Song | null>(initial);
    const slots = createRoot((d) => {
      dispose = d;
      return createPreviewSlots(selected, (item) => item.id);
    });
    // Writes apply once Solid flushes (a microtask, which fake timers don't run).
    const select = (item: Song | null) => {
      setSelected(item);
      flush();
    };
    // The screen's first selection settles like any other.
    flush();
    vi.advanceTimersByTime(200);
    const playing = () => {
      flush();
      return slots.find((slot) => slot.playing())?.item()?.id ?? null;
    };
    const loaded = () => {
      flush();
      return slots.map((slot) => slot.item()?.id ?? null);
    };
    return { select, playing, loaded };
  }

  it("keeps playing the selection it starts with", () => {
    const { playing } = setup(song("a"));
    vi.advanceTimersByTime(1000);
    expect(playing()).toBe("a");
  });

  it("starts a selection once it has settled, keeping the old one to fade out", () => {
    const { select, playing, loaded } = setup(song("a"));

    select(song("b"));
    vi.advanceTimersByTime(199);
    expect(playing()).toBe("a");

    vi.advanceTimersByTime(1);
    expect(playing()).toBe("b");
    expect(loaded()).toEqual(["a", "b"]);

    vi.advanceTimersByTime(600);
    expect(loaded()).toEqual([null, "b"]);
  });

  it("stops right away while the selection keeps changing", () => {
    const { select, playing } = setup(song("a"));

    select(song("b"));
    vi.advanceTimersByTime(100);
    select(song("c"));
    expect(playing()).toBeNull();

    vi.advanceTimersByTime(200);
    expect(playing()).toBe("c");
  });

  it("doesn't restart when the same item comes back", () => {
    const { select, loaded } = setup(song("a"));

    select({ id: "a" });
    vi.advanceTimersByTime(1000);
    expect(loaded()).toEqual(["a", null]);
  });

  it("goes quiet for an empty selection", () => {
    const { select, playing } = setup(song("a"));

    select(null);
    vi.advanceTimersByTime(200);
    expect(playing()).toBeNull();
  });
});
