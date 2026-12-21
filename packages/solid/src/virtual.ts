import {
  elementScroll,
  observeElementOffset,
  observeElementRect,
  observeWindowOffset,
  observeWindowRect,
  Virtualizer,
  type VirtualizerOptions,
  windowScroll,
} from "@tanstack/virtual-core";
import { type Accessor, createMemo, createSignal, onSettled, untrack } from "solid-js";

interface ListOptions {
  count: number;
  estimateSize: (index: number) => number;
  overscan?: number;
}

/** Solid 2 bridge for the lifecycle hooks used by TanStack Virtual's own adapters. */
function createVirtualizer<T extends HTMLElement | Window>(options: Accessor<VirtualizerOptions<T, Element>>) {
  const [version, setVersion] = createSignal(0, { ownedWrite: true });
  let applying = false;
  let mounted = false;
  // Synchronous notifications while measuring are covered by the same options update.
  const onChange = () => {
    if (!applying) setVersion((v) => v + 1);
  };
  const config = createMemo(options);
  const virtual = new Virtualizer<T, Element>(untrack(config));
  /* oxlint-disable eslint/no-underscore-dangle */
  const applied = createMemo(() => {
    const current = config();
    applying = true;
    try {
      virtual.setOptions({ ...current, onChange });
      virtual.measure();
      // Do not attach DOM listeners for a render that never mounts.
      if (mounted) virtual._willUpdate();
    } finally {
      applying = false;
    }
    return current;
  });
  onSettled(() => {
    mounted = true;
    const cleanup = virtual._didMount();
    virtual._willUpdate();
    return cleanup;
  });
  /* oxlint-enable eslint/no-underscore-dangle */

  const items = createMemo(() => {
    applied();
    version();
    return virtual.getVirtualItems();
  });
  const totalSize = () => {
    applied();
    version();
    return virtual.getTotalSize();
  };
  return { items, totalSize, scrollToIndex: virtual.scrollToIndex };
}

export function createElementVirtualizer(
  options: Accessor<ListOptions & { getScrollElement: () => HTMLElement | null | undefined }>,
) {
  return createVirtualizer<HTMLElement>(() => {
    const { getScrollElement, ...list } = options();
    return {
      ...list,
      getScrollElement: () => getScrollElement() ?? null,
      observeElementRect,
      observeElementOffset,
      scrollToFn: elementScroll,
    };
  });
}

export function createWindowVirtualizer(options: Accessor<ListOptions & { scrollMargin?: number }>) {
  return createVirtualizer<Window>(() => ({
    ...options(),
    getScrollElement: () => window,
    initialOffset: () => window.scrollY,
    observeElementRect: observeWindowRect,
    observeElementOffset: observeWindowOffset,
    scrollToFn: windowScroll,
  }));
}
