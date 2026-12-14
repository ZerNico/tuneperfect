import { debounce } from "@solid-primitives/scheduled";
import { type Accessor, createEffect, createMemo, createSignal, onCleanup, untrack } from "solid-js";

/** How long the selection has to rest before its preview starts. */
const SETTLE_MS = 200;
/** How long the previous preview keeps its slot after a swap, so it can fade out. */
const RELEASE_MS = 600;

export interface PreviewSlot<T> {
  item: Accessor<T | null>;
  /** The active slot with something in it. */
  playing: Accessor<boolean>;
}

/**
 * Two preview slots that take turns, so the next preview loads and fades in while the
 * previous one fades out. A new selection starts once it has rested for `SETTLE_MS`; while
 * the selection keeps changing (scrolling), the current preview stops right away instead of
 * playing on. `key` tells when the selection is still the same item, which mustn't restart.
 *
 * Starts with the current selection in the first slot, so returning to a screen doesn't
 * restart its preview.
 */
export function createPreviewSlots<T>(selected: Accessor<T | null>, key: (item: T) => string) {
  // The timers decide on the latest state, so it's kept here too: signal reads lag behind until Solid flushes.
  // Boxed: `T` may be a function, which a signal would take for a derived value or an updater.
  const contents: (T | null)[] = [untrack(selected), null];
  let current = 0;
  const [slots, setSlots] = createSignal<{ items: readonly (T | null)[]; active: number }>({
    items: [...contents],
    active: current,
  });
  let releaseTimeout: ReturnType<typeof setTimeout> | undefined;
  let pending = false;

  const publish = () => setSlots({ items: [...contents], active: current });

  const stop = () => {
    clearTimeout(releaseTimeout);
    contents[current] = null;
    publish();
  };

  const swapTo = (item: T | null) => {
    const playing = contents[current];
    if (item && playing && key(playing) === key(item)) return;

    clearTimeout(releaseTimeout);
    const previous = current;
    current = 1 - previous;
    contents[current] = item;
    publish();
    releaseTimeout = setTimeout(() => {
      contents[previous] = null;
      publish();
    }, RELEASE_MS);
  };

  // Cleared with the owner, like the timeout below.
  // oxlint-disable-next-line solid/reactivity
  const settle = debounce((item: T | null) => {
    pending = false;
    swapTo(item);
  }, SETTLE_MS);

  createEffect(selected, (item) => {
    if (pending) stop();
    pending = true;
    settle(item);
  });

  onCleanup(() => clearTimeout(releaseTimeout));

  return [0, 1].map((index): PreviewSlot<T> => {
    const item = createMemo(() => slots().items[index] ?? null);
    return {
      item,
      playing: () => slots().active === index && item() !== null,
    };
  });
}
