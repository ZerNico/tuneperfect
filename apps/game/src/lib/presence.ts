import { type Accessor, createEffect, createMemo, createSignal } from "solid-js";

/**
 * Keeps something on screen for `exitMs` after it went away, so it can animate out: `value` is what to show (the
 * last one while leaving), `leaving` says it's on its way out. Entering is up to CSS (`starting:` variants).
 */
export function createPresence<T>(source: Accessor<T | null | undefined | false>, exitMs: number) {
  // Boxed: `T` may be a function, which a signal would take for a derived value or an updater.
  const [shown, setShown] = createSignal<{ value: T } | undefined>(undefined);
  const [leaving, setLeaving] = createSignal(false);

  createEffect(source, (value) => {
    if (value) {
      setShown({ value });
      setLeaving(false);
      return;
    }
    setLeaving(true);
    const timer = setTimeout(() => {
      setShown(undefined);
      setLeaving(false);
    }, exitMs);
    return () => clearTimeout(timer);
  });

  return { value: () => shown()?.value, leaving };
}

export interface PresenceRow<T> {
  item: T;
  /** On its way out: no longer in the list, kept for its exit animation. */
  leaving: boolean;
}

/**
 * A list whose removed items stay `exitMs` longer, marked as leaving, at the place they were, so they can animate
 * out. Items that come back before then are simply there again.
 */
export function createPresenceList<T>(
  items: Accessor<readonly T[]>,
  key: (item: T) => unknown,
  exitMs: number,
): Accessor<PresenceRow<T>[]> {
  const [gone, setGone] = createSignal<ReadonlySet<unknown>>(new Set());

  const rows = createMemo<PresenceRow<T>[]>((previous = []) => {
    const current = items();
    const present = new Set(current.map(key));
    const expired = gone();
    const next: PresenceRow<T>[] = current.map((item) => ({ item, leaving: false }));
    // Leaving rows keep their place: after the row that was before them. Only a row already leaving can have
    // expired: keys come back (a medley song removed, added and removed again), and `gone` may still hold one.
    previous.forEach((row, index) => {
      const id = key(row.item);
      if (present.has(id) || (row.leaving && expired.has(id))) return;
      const before = index > 0 ? key(previous[index - 1]!.item) : undefined;
      const at = before === undefined ? 0 : next.findIndex((other) => key(other.item) === before) + 1;
      next.splice(at, 0, { item: row.item, leaving: true });
    });
    return next;
  });

  // Each leaving row goes after its exit. The set only holds the latest batch (a row that left isn't in `previous`
  // again, and one that came back is in the list, where `gone` doesn't apply).
  createEffect(rows, (current) => {
    const leaving = current.filter((row) => row.leaving).map((row) => key(row.item));
    if (!leaving.length) return;
    const timer = setTimeout(() => setGone(new Set(leaving)), exitMs);
    return () => clearTimeout(timer);
  });

  return rows;
}
