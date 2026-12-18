/**
 * Virtualizer on `@tanstack/virtual-core` for Solid 2 (`@tanstack/solid-virtual` is still on Solid 1), scrolling
 * an element. Options are read reactively: a new count or row size applies (and measures again) on its own.
 */
import {
  elementScroll,
  observeElementOffset,
  observeElementRect,
  type ScrollToOptions,
  type VirtualItem,
  Virtualizer,
  type VirtualizerOptions,
} from "@tanstack/virtual-core";
import { type Accessor, createMemo, createSignal, onSettled, untrack } from "solid-js";

interface ElementVirtualizerOptions {
  count: number;
  getScrollElement: () => HTMLElement | null | undefined;
  estimateSize: (index: number) => number;
  overscan?: number;
}

export interface ElementVirtualizer {
  items: Accessor<VirtualItem[]>;
  totalSize: Accessor<number>;
  scrollToIndex: (index: number, options?: ScrollToOptions) => void;
}

export function createElementVirtualizer(options: Accessor<ElementVirtualizerOptions>): ElementVirtualizer {
  // Bumped whenever the virtualizer has news (scrolling, resizing); that may happen while Solid updates.
  const [version, setVersion] = createSignal(0, { ownedWrite: true });
  // New options are no news: the rows read them in the same update (a bump would draw them a frame late).
  let applying = false;
  const resolve = (current: ElementVirtualizerOptions): VirtualizerOptions<HTMLElement, Element> => ({
    ...current,
    getScrollElement: () => current.getScrollElement() ?? null,
    observeElementRect,
    observeElementOffset,
    scrollToFn: elementScroll,
    onChange: () => {
      if (!applying) setVersion((v) => v + 1);
    },
  });

  const virtualizer = new Virtualizer(resolve(untrack(options)));

  // `_willUpdate` and `_didMount` are the hooks TanStack's own adapters drive the core with.
  /* oxlint-disable eslint/no-underscore-dangle */
  // A memo, not an effect relaying a version bump: whatever reads the rows gets the new count in the same update.
  const applied = createMemo(() => {
    const current = options();
    applying = true;
    try {
      virtualizer.setOptions(resolve(current));
      // A new size estimate only counts once measured again.
      virtualizer.measure();
      virtualizer._willUpdate();
    } finally {
      applying = false;
    }
    return current;
  });
  onSettled(() => {
    const cleanup = virtualizer._didMount();
    virtualizer._willUpdate();
    return cleanup;
  });
  /* oxlint-enable eslint/no-underscore-dangle */

  return {
    items: createMemo(() => {
      applied();
      version();
      return virtualizer.getVirtualItems();
    }),
    totalSize: () => {
      applied();
      version();
      return virtualizer.getTotalSize();
    },
    scrollToIndex: (index, scrollOptions) => virtualizer.scrollToIndex(index, scrollOptions),
  };
}
