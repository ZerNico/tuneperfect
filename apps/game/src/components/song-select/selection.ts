import { type Accessor, createSignal, untrack } from "solid-js";

import { nearestSurvivorIndex } from "~/lib/utils/array";

const artists = new Intl.Collator(undefined, { sensitivity: "base" });

/** Skip consecutive songs by the same artist in the visible order. Land on the
 * first song of the neighbouring artist in either direction, without wrapping. */
export function adjacentArtist(items: readonly { artist: string }[], index: number, direction: -1 | 1) {
  const current = items[index];
  if (!current) return index;
  let next = index + direction;
  while (items[next] && artists.compare(items[next]!.artist, current.artist) === 0) next += direction;
  const target = items[next];
  if (!target) return index;
  if (direction === -1) {
    while (next > 0 && artists.compare(items[next - 1]!.artist, target.artist) === 0) next--;
  }
  return next;
}

export function pageIndex(index: number, count: number, size: number, direction: -1 | 1) {
  if (!count) return -1;
  return Math.min(count - 1, Math.max(0, index + direction * size));
}

/** The browser's selection in one list of results. */
export interface Selection<T> {
  /** The results it was picked from. */
  items: readonly T[];
  /** The selected item's id; while nothing matches, the one to come back to. */
  id: string | null;
  /** Where the selected item is in `items`; -1 while nothing matches. */
  index: number;
}

/**
 * Where the selection is in new results. The selection stays on its song. When that
 * song is gone, one that left the library hands the selection to its nearest neighbour that's still there, one the
 * search or filters hide to the first result.
 */
export function reconcileSelection<T>(
  previous: Selection<T> | undefined,
  items: readonly T[],
  initialId: string | null,
  getId: (item: T) => string,
  inLibrary: (id: string) => boolean,
): Selection<T> {
  const id = previous?.id ?? initialId;
  // Nothing to select: keep the id, so the song is selected again when it shows up again.
  if (items.length === 0) return { items, id, index: -1 };

  let index = id === null ? 0 : items.findIndex((item) => getId(item) === id);
  if (index === -1) {
    // (Only read: the helper doesn't change the lists.)
    const left = previous && id !== null && !inLibrary(id);
    index = left ? nearestSurvivorIndex(previous.items as T[], items as T[], id, getId) : 0;
  }
  return { items, id: getId(items[index]!), index };
}

/** A filter fallback and a user pick update the same cursor. Picking the pre-filter
 * song again must work even when its ID was also the last explicit pick. */
export function createResultSelection<T>(
  results: Accessor<readonly T[]>,
  initialId: string | null,
  getId: (item: T) => string,
  inLibrary: (id: string) => boolean,
) {
  const [selection, setSelection] = createSignal<Selection<T>>((previous) =>
    reconcileSelection(previous, results(), initialId, getId, inLibrary),
  );
  function select(index: number) {
    const items = untrack(results);
    const item = items[index];
    if (item === undefined) return;
    setSelection((current) =>
      current.items === items && current.index === index ? current : { items, index, id: getId(item) },
    );
  }
  return { selection, select };
}
