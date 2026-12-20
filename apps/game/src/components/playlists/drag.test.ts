import { createRoot, flush } from "solid-js";
import { afterEach, expect, it, vi } from "vitest";

import { createPlaylistDrag, rowAt } from "./drag";

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  vi.unstubAllGlobals();
});

function setup() {
  const events = new EventTarget();
  const scroller = {
    scrollTop: 0,
    getBoundingClientRect: () => ({ top: 100, bottom: 300 }),
    querySelector: () => ({ offsetHeight: 40 }),
  };
  class Grip {
    closest() {
      return scroller;
    }
  }
  vi.stubGlobal("HTMLElement", Grip);
  vi.stubGlobal("window", events);
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  const drop = vi.fn();
  const cancel = vi.fn();
  const drag = createRoot((cleanup) => {
    dispose = cleanup;
    return createPlaylistDrag({ count: () => 10, position: () => 0, set: vi.fn(), drop, cancel });
  });
  const down = { currentTarget: new Grip(), button: 0, pointerId: 1, clientY: 105, preventDefault: vi.fn() };
  drag.grab(down as unknown as PointerEvent);
  flush();
  const emit = (type: string, pointerId = 1) => {
    events.dispatchEvent(Object.assign(new Event(type), { clientY: 225, pointerId }));
    flush();
  };
  return { drag, drop, cancel, emit };
}

it("uses scroll position and clamps to real slots", () => {
  expect(rowAt(120, 100, 100, 40, 10)).toBe(3);
  expect(rowAt(0, 100, 0, 40, 10)).toBe(0);
  expect(rowAt(900, 100, 0, 40, 10)).toBe(9);
  expect(rowAt(120, 100, 0, 40, 0)).toBeUndefined();
});

it("drops on the release position before the next frame and ignores unrelated pointers", () => {
  const { drag, drop, emit } = setup();
  emit("pointerup", 2);
  expect(drag.dragging()).toBe(true);
  emit("pointerup");
  emit("pointerup");
  expect(drop).toHaveBeenCalledExactlyOnceWith(3);
  expect(drag.dragging()).toBe(false);
});

it.each(["blur", "pointercancel"])("cancels without saving on %s", (event) => {
  const { drag, drop, cancel, emit } = setup();
  emit(event);
  emit("pointerup");
  expect(cancel).toHaveBeenCalledOnce();
  expect(drop).not.toHaveBeenCalled();
  expect(drag.dragging()).toBe(false);
});

it("disposes the frame and pointer handlers when switching playlists", () => {
  const { drop, cancel, emit } = setup();
  dispose?.();
  dispose = undefined;
  emit("pointerup");
  emit("blur");
  expect(cancelAnimationFrame).toHaveBeenCalledOnce();
  expect(drop).not.toHaveBeenCalled();
  expect(cancel).not.toHaveBeenCalled();
});
