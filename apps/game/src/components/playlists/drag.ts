import { createSignal, onCleanup } from "solid-js";

import { createFrameLoop } from "~/lib/frame-loop";

/** Rows slide into place during a move. Hit-test their fixed slots, not the animated elements. */
export function rowAt(y: number, top: number, scrollTop: number, height: number, count: number) {
  if (!height || !count) return;
  const index = Math.floor((y - top + scrollTop) / height);
  return Math.max(0, Math.min(count - 1, index));
}

interface DragOptions {
  count: () => number;
  position: () => number;
  set: (index: number) => void;
  drop: (index: number) => void;
  cancel: () => void;
}

export function createPlaylistDrag(options: DragOptions) {
  const [dragging, setDragging] = createSignal(false);
  let drag: { controller: AbortController; scroller: HTMLElement; y: number } | undefined;
  onCleanup(() => drag?.controller.abort());

  function stop() {
    if (!drag) return;
    drag.controller.abort();
    drag = undefined;
    setDragging(false);
  }

  function aim(scroller: HTMLElement, y: number, scroll = false) {
    const height = scroller.querySelector<HTMLElement>("[data-playlist-row]")?.offsetHeight;
    if (!height) return;
    const box = scroller.getBoundingClientRect();
    if (scroll) {
      if (y < box.top + height / 2) scroller.scrollTop -= 8;
      else if (y > box.bottom - height / 2) scroller.scrollTop += 8;
    }
    const index = rowAt(y, box.top, scroller.scrollTop, height, options.count());
    if (index !== undefined && index !== options.position()) options.set(index);
    return index;
  }

  createFrameLoop(() => {
    if (drag) aim(drag.scroller, drag.y, true);
  }, dragging);

  function grab(event: PointerEvent) {
    if (drag || event.button !== 0 || !(event.currentTarget instanceof HTMLElement)) return false;
    const scroller = event.currentTarget.closest<HTMLElement>("[data-playlist-scroll]");
    if (!scroller) return false;
    event.preventDefault();
    const { pointerId } = event;
    const controller = new AbortController();
    const { signal } = controller;
    drag = { controller, scroller, y: event.clientY };
    setDragging(true);
    window.addEventListener(
      "pointermove",
      (e) => {
        if (drag && e.pointerId === pointerId) drag.y = e.clientY;
      },
      { signal },
    );
    window.addEventListener(
      "pointerup",
      (e) => {
        if (e.pointerId !== pointerId) return;
        // A quick release can precede the next frame and the next Solid flush.
        const target = aim(scroller, e.clientY);
        stop();
        if (target === undefined) options.cancel();
        else options.drop(target);
      },
      { signal },
    );
    const cancel = () => {
      stop();
      options.cancel();
    };
    window.addEventListener(
      "pointercancel",
      (e) => {
        if (e.pointerId === pointerId) cancel();
      },
      { signal },
    );
    window.addEventListener("blur", cancel, { signal });
    return true;
  }

  return { dragging, grab, stop, aim };
}
