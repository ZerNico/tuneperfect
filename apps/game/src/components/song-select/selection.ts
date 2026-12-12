import { nearestSurvivorIndex } from "~/lib/utils/array";

/** The browser's selection in one list of results. */
export interface Selection<T> {
  /** The results it was picked from. */
  items: readonly T[];
  /** The id that was asked for last (a pick, or the one remembered from an earlier visit). */
  requested: string | null;
  /** The selected item's id; while nothing matches, the one to come back to. */
  id: string | null;
  /** Where the selected item is in `items`; -1 while nothing matches. */
  index: number;
}

/**
 * Where the selection is in new results. A new request wins; otherwise the selection stays on its song. When that
 * song is gone, one that left the library hands the selection to its nearest neighbour that's still there, one the
 * search or filters hide to the first result.
 */
export function reconcileSelection<T>(
  previous: Selection<T> | undefined,
  items: readonly T[],
  requested: string | null,
  getId: (item: T) => string,
  inLibrary: (id: string) => boolean,
): Selection<T> {
  const id = previous && previous.requested === requested ? previous.id : requested;
  // Nothing to select: keep the id, so the song is selected again when it shows up again.
  if (items.length === 0) return { items, requested, id, index: -1 };

  let index = id === null ? 0 : items.findIndex((item) => getId(item) === id);
  if (index === -1) {
    // (Only read: the helper doesn't change the lists.)
    const left = previous && id !== null && !inLibrary(id);
    index = left ? nearestSurvivorIndex(previous.items as T[], items as T[], id, getId) : 0;
  }
  return { items, requested, id: getId(items[index]!), index };
}
