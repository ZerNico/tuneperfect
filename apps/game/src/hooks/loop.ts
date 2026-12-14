import { createSignal, untrack } from "solid-js";

import { access, type MaybeAccessor } from "~/lib/utils/access";

/** `value` kept in `[0, count)`; 0 while `count` is 0. */
export const clampIndex = (value: number, count: number) => Math.max(0, Math.min(value, count - 1));

/** `value` wrapped around into `[0, count)`; 0 while `count` is 0. */
export const wrapIndex = (value: number, count: number) => (count > 0 ? ((value % count) + count) % count : 0);

export interface ListLayout {
  count: number;
  columns?: number;
  wrap?: boolean;
}

/**
 * Where a step of `delta` from `current` lands, or undefined if it goes nowhere. A held key stops at the ends
 * instead of wrapping. In a grid, single steps run through all items (wrapping), row steps stop at the edges.
 */
export function nextListPosition(current: number, delta: number, layout: ListLayout, held = false) {
  const { count, columns } = layout;
  if (count === 0) return undefined;
  const target = current + delta;
  if (held && (target < 0 || target >= count)) return undefined;
  if (columns !== undefined) {
    if (Math.abs(delta) === 1) return wrapIndex(target, count);
    if (target >= 0 && target < count) return target;
    // Down from a row above the last one, where the column is empty: the last item.
    if (delta > 0 && Math.floor(current / columns) < Math.floor((count - 1) / columns)) return count - 1;
    return undefined;
  }
  if (layout.wrap === false) return clampIndex(target, count);
  return wrapIndex(target, count);
}

/**
 * A position in `[0, max)` that wraps around at both ends. Stays 0 while `max` is 0.
 *
 * Setters are batched: `position()` only has a new value after the update. `set` returns the position it set, for
 * code that needs it right away (e.g. to scroll to it).
 */
export function createLoop(max: MaybeAccessor<number>) {
  // Derived from the count, so it stays on the list when that shrinks; writes become its new previous value.
  const [position, setPosition] = createSignal<number>((previous) => clampIndex(previous ?? 0, access(max)));

  // Actions (often called from effects or key handlers): they read the count as it is.
  const set = (value: number) => {
    const next = clampIndex(
      value,
      untrack(() => access(max)),
    );
    setPosition(next);
    return next;
  };
  // Updaters: two steps before the update lands both count.
  const increment = () =>
    setPosition((current) =>
      wrapIndex(
        current + 1,
        untrack(() => access(max)),
      ),
    );
  const decrement = () =>
    setPosition((current) =>
      wrapIndex(
        current - 1,
        untrack(() => access(max)),
      ),
    );

  return { position, increment, decrement, set };
}
