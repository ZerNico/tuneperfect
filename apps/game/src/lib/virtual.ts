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
import { type Accessor, createMemo, createRenderEffect, createSignal, onSettled, untrack } from "solid-js";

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
  // Bumped whenever the virtualizer has news (scrolling, resizing, new options); that may happen while Solid updates.
  const [version, setVersion] = createSignal(0, { ownedWrite: true });
  const resolve = (current: ElementVirtualizerOptions): VirtualizerOptions<HTMLElement, Element> => ({
    ...current,
    getScrollElement: () => current.getScrollElement() ?? null,
    observeElementRect,
    observeElementOffset,
    scrollToFn: elementScroll,
    onChange: () => setVersion((v) => v + 1),
  });

  const virtualizer = new Virtualizer(resolve(untrack(options)));

  // `_willUpdate` and `_didMount` are the hooks TanStack's own adapters drive the core with.
  /* oxlint-disable eslint/no-underscore-dangle */
  createRenderEffect(options, (current) => {
    virtualizer.setOptions(resolve(current));
    // A new size estimate only counts once measured again.
    virtualizer.measure();
    virtualizer._willUpdate();
    setVersion((v) => v + 1);
  });
  onSettled(() => {
    const cleanup = virtualizer._didMount();
    virtualizer._willUpdate();
    return cleanup;
  });
  /* oxlint-enable eslint/no-underscore-dangle */

  return {
    items: createMemo(() => {
      version();
      return virtualizer.getVirtualItems();
    }),
    totalSize: () => {
      version();
      return virtualizer.getTotalSize();
    },
    scrollToIndex: (index, scrollOptions) => virtualizer.scrollToIndex(index, scrollOptions),
  };
}
