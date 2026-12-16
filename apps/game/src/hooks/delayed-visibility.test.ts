import { createRoot, createSignal, flush } from "solid-js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { createDelayedVisibility } from "./delayed-visibility";

let dispose: () => void;
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  dispose();
  vi.useRealTimers();
});

function setup() {
  const [source, setSource] = createSignal<string>();
  const shown = createRoot((d) => {
    dispose = d;
    return createDelayedVisibility(source, 400, 500);
  });
  flush();
  const set = (value: string | undefined) => {
    setSource(value);
    flush();
  };
  const read = () => {
    flush();
    return shown();
  };
  return { set, read };
}

it("never shows a load that finishes within the delay", () => {
  const { set, read } = setup();
  set("song");
  vi.advanceTimersByTime(399);
  expect(read()).toBeUndefined();
  set(undefined);
  vi.advanceTimersByTime(1000);
  expect(read()).toBeUndefined();
});

it("keeps a shown indicator for the minimum time, then hides it", () => {
  const { set, read } = setup();
  set("song");
  vi.advanceTimersByTime(400);
  expect(read()).toBe("song");
  vi.advanceTimersByTime(50);
  set(undefined);
  expect(read()).toBe("song");
  vi.advanceTimersByTime(449);
  expect(read()).toBe("song");
  vi.advanceTimersByTime(1);
  expect(read()).toBeUndefined();
});

it("follows a new value while shown and hides at once after the minimum", () => {
  const { set, read } = setup();
  set("first");
  vi.advanceTimersByTime(400);
  set("second");
  expect(read()).toBe("second");
  vi.advanceTimersByTime(600);
  set(undefined);
  expect(read()).toBeUndefined();
});
