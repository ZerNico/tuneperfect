import { type Accessor, createEffect, createMemo, createSignal, onSettled } from "solid-js";

export const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));
export const easeOutCubic = (x: number) => 1 - (1 - x) ** 3;
export const easeOutQuart = (x: number) => 1 - (1 - x) ** 4;

export function prefersReducedMotion() {
  return matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Whether to keep still. True until mounted (the server can't know, and nothing should start moving before it's
 * known), then follows the visitor's setting, also when it changes while the page is open.
 */
export function useReducedMotion() {
  const [reduced, setReduced] = createSignal(true);
  onSettled(() => {
    const query = matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  });
  return reduced;
}

/** Whether the element is (nearly) on screen; false during SSR and until mounted. */
export function useInView(element: Accessor<Element | undefined>, rootMargin = "100px") {
  const [inView, setInView] = createSignal(false);
  // Follows the element: a ref's signal write is only readable after the next flush, so a one-off read when
  // mounted would still find nothing.
  createEffect(element, (target) => {
    if (!target) return;
    const observer = new IntersectionObserver(([entry]) => setInView(!!entry?.isIntersecting), { rootMargin });
    observer.observe(target);
    return () => observer.disconnect();
  });
  return inView;
}

/**
 * Calls back every animation frame while `active` is true, with the time since the first active frame.
 * Sections pass their in-view state: off screen no frames are even scheduled.
 */
export function useFrame(callback: (elapsed: number, now: number) => void, active: Accessor<boolean> = () => true) {
  let start: number | undefined;
  // Through a memo: effects don't compare, and only a real change should start or stop the loop.
  const running = createMemo(active);
  createEffect(running, (on) => {
    if (!on) return;
    let frame = requestAnimationFrame(function loop(now) {
      start ??= now;
      callback(now - start, now);
      frame = requestAnimationFrame(loop);
    });
    return () => cancelAnimationFrame(frame);
  });
}
