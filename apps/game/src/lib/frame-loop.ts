import { type Accessor, createEffect, createMemo } from "solid-js";

/**
 * Calls back every animation frame while `active` is true (replaces `createRAF` from `@solid-primitives/raf`).
 * Nothing is scheduled while inactive, and the loop stops with its owner.
 */
export function createFrameLoop(callback: (now: number) => void, active: Accessor<boolean> = () => true) {
  // Through a memo: effects don't compare, and only a real change should start or stop the loop.
  const running = createMemo(active);
  createEffect(running, (on) => {
    if (!on) return;
    let frame = requestAnimationFrame(function loop(now) {
      callback(now);
      frame = requestAnimationFrame(loop);
    });
    return () => cancelAnimationFrame(frame);
  });
}
