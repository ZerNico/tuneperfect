import { createRoot, createSignal, flush } from "solid-js";
import { afterEach, expect, it, vi } from "vitest";

import { createPresence, createPresenceList } from "./presence";

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  vi.useRealTimers();
});

const root = <T>(fn: () => T) =>
  createRoot((cleanup) => {
    dispose = cleanup;
    return fn();
  });

it("keeps a value while it leaves", async () => {
  vi.useFakeTimers();
  const [source, setSource] = createSignal<string | null>(null);
  const presence = root(() => createPresence(source, 200));
  setSource("a");
  flush();
  expect([presence.value(), presence.leaving()]).toEqual(["a", false]);
  setSource(null);
  flush();
  expect([presence.value(), presence.leaving()]).toEqual(["a", true]);
  await vi.advanceTimersByTimeAsync(200);
  flush();
  expect([presence.value(), presence.leaving()]).toEqual([undefined, false]);
});

it("keeps removed rows in place while they leave, and drops them after", async () => {
  vi.useFakeTimers();
  const [items, setItems] = createSignal(["a", "b", "c"]);
  const rows = root(() => createPresenceList(items, (item) => item, 200));
  flush();
  const view = () => rows().map((row) => (row.leaving ? `(${row.item})` : row.item));
  expect(view()).toEqual(["a", "b", "c"]);
  setItems(["a", "c", "d"]);
  flush();
  expect(view()).toEqual(["a", "(b)", "c", "d"]);
  await vi.advanceTimersByTimeAsync(200);
  flush();
  expect(view()).toEqual(["a", "c", "d"]);
});

it("brings a leaving row back when it's added again in time", async () => {
  vi.useFakeTimers();
  const [items, setItems] = createSignal(["a", "b"]);
  const rows = root(() => createPresenceList(items, (item) => item, 200));
  flush();
  setItems(["a"]);
  flush();
  setItems(["a", "b"]);
  flush();
  await vi.advanceTimersByTimeAsync(300);
  flush();
  expect(rows().map((row) => `${row.item}${row.leaving ? "!" : ""}`)).toEqual(["a", "b"]);
});

it("lets a row leave again after it came back (keys can repeat)", async () => {
  vi.useFakeTimers();
  const [items, setItems] = createSignal(["a"]);
  const rows = root(() => createPresenceList(items, (item) => item, 200));
  flush();
  const view = () => rows().map((row) => (row.leaving ? `(${row.item})` : row.item));

  setItems([]);
  flush();
  await vi.advanceTimersByTimeAsync(200);
  flush();
  expect(view()).toEqual([]);

  setItems(["a"]);
  flush();
  expect(view()).toEqual(["a"]);
  // The same key leaving a second time animates out again, instead of vanishing at once.
  setItems([]);
  flush();
  expect(view()).toEqual(["(a)"]);
  await vi.advanceTimersByTimeAsync(200);
  flush();
  expect(view()).toEqual([]);
});
