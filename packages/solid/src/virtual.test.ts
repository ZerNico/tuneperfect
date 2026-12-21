import { createRoot, createSignal, flush } from "solid-js";
import { afterEach, expect, it, vi } from "vitest";

import { createElementVirtualizer, createWindowVirtualizer } from "./virtual";

const viewport = () => {
  const target = Object.assign(new EventTarget(), {
    innerWidth: 400,
    innerHeight: 100,
    scrollY: 0,
    scrollTo: vi.fn(),
    setTimeout,
    clearTimeout,
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: vi.fn(),
  });
  return Object.assign(target, { window: target });
};
afterEach(() => vi.unstubAllGlobals());

it("tracks page offsets and margins, and removes observers on disposal", () => {
  const win = viewport();
  win.scrollY = 250;
  vi.stubGlobal("window", win);
  const remove = vi.spyOn(win, "removeEventListener");
  const [margin, setMargin] = createSignal(50);
  const { list, dispose } = createRoot((dispose) => ({
    list: createWindowVirtualizer(() => ({ count: 100, estimateSize: () => 50, scrollMargin: margin(), overscan: 0 })),
    dispose,
  }));
  try {
    flush();
    expect(list.items().map((row) => row.index)).toEqual([4, 5]);
    setMargin(100);
    flush();
    expect(list.items().map((row) => row.index)).toEqual([3, 4]);
    win.scrollY = 600;
    win.dispatchEvent(new Event("scroll"));
    flush();
    expect(list.items()[0]?.index).toBe(10);
    expect(list.totalSize()).toBe(5000);
  } finally {
    dispose();
  }
  expect(remove.mock.calls.map(([name]) => name)).toEqual(expect.arrayContaining(["scroll", "resize"]));
});

it("measures changed row estimates and counts together and supports controller scrolling", () => {
  const element = Object.assign(new EventTarget(), {
    ownerDocument: { defaultView: viewport() },
    clientWidth: 400,
    clientHeight: 100,
    scrollHeight: 1000,
    scrollTop: 0,
    scrollTo: vi.fn(),
  });
  const [height, setHeight] = createSignal(25);
  const [count, setCount] = createSignal(10);
  const { list, dispose } = createRoot((dispose) => ({
    list: createElementVirtualizer(() => {
      const size = height();
      return {
        getScrollElement: () => element as unknown as HTMLElement,
        count: count(),
        estimateSize: () => size,
        overscan: 0,
      };
    }),
    dispose,
  }));
  try {
    flush();
    expect(list.totalSize()).toBe(250);
    expect(list.items()).toHaveLength(4);
    setHeight(50);
    setCount(20);
    flush();
    expect(list.totalSize()).toBe(1000);
    expect(list.items()).toHaveLength(2);
    list.scrollToIndex(8, { align: "start" });
    expect(element.scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 400 }));
    setCount(0);
    flush();
    expect(list.items()).toEqual([]);
    expect(list.totalSize()).toBe(0);
  } finally {
    dispose();
  }
});
