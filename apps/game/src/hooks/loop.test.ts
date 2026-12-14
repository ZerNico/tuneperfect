import { createRoot, createSignal, flush } from "solid-js";
import { describe, expect, it } from "vitest";

import { createLoop, nextListPosition } from "./loop";

describe("nextListPosition", () => {
  it("wraps a list unless held or told not to", () => {
    expect(nextListPosition(4, 1, { count: 5 })).toBe(0);
    expect(nextListPosition(0, -1, { count: 5 })).toBe(4);
    expect(nextListPosition(4, 1, { count: 5 }, true)).toBeUndefined();
    expect(nextListPosition(4, 1, { count: 5, wrap: false })).toBe(4);
    expect(nextListPosition(0, 1, { count: 0 })).toBeUndefined();
  });

  it("steps through a grid: single steps wrap, rows stop at the edges", () => {
    const grid = { count: 7, columns: 3 };
    expect(nextListPosition(6, 1, grid)).toBe(0);
    expect(nextListPosition(1, 3, grid)).toBe(4);
    expect(nextListPosition(1, -3, grid)).toBeUndefined();
    // Down into the last row where the column is empty: the last item.
    expect(nextListPosition(5, 3, grid)).toBe(6);
    expect(nextListPosition(6, 3, grid)).toBeUndefined();
  });
});

describe("createLoop", () => {
  // Created in a root, written from outside it: writes inside an owned scope aren't allowed.
  const setup = (count: number) => {
    const [max, setMax] = createSignal(count);
    const { dispose, loop } = createRoot((dispose) => ({ dispose, loop: createLoop(max) }));
    return { loop, setMax, dispose };
  };

  it("returns what it set, readable after the update", () => {
    const { loop, dispose } = setup(5);
    expect(loop.set(7)).toBe(4);
    flush();
    expect(loop.position()).toBe(4);
    dispose();
  });

  it("counts every step before the update lands", () => {
    const { loop, dispose } = setup(5);
    loop.increment();
    loop.increment();
    loop.decrement();
    loop.decrement();
    loop.decrement();
    flush();
    expect(loop.position()).toBe(4);
    dispose();
  });

  it("stays on the list when it shrinks", () => {
    const { loop, setMax, dispose } = setup(5);
    loop.set(4);
    flush();
    setMax(2);
    flush();
    expect(loop.position()).toBe(1);
    setMax(0);
    flush();
    expect(loop.position()).toBe(0);
    setMax(3);
    flush();
    expect(loop.position()).toBe(0);
    dispose();
  });
});
