import { createEffect, createSignal, onFlush, untrack } from "solid-js";

import { playSound } from "~/lib/sound";
import { access, type MaybeAccessor } from "~/lib/utils/access";

import { createLoop, nextListPosition } from "./loop";
import { type Action, type NavigationActions, useNavigation } from "./navigation";

export { nextListPosition } from "./loop";

const LIST_REPEAT_MS = 120;

interface ListNavigationOptions {
  count: number;
  layer?: number;
  enabled?: boolean;
  /** Items per row: left/right step through all items (wrapping), up/down move a row (stopping at the edges). */
  columns?: number;
  /** Without columns: the actions stepping back and forth. Defaults to up/down. */
  keys?: readonly [previous: Action, next: Action];
  /** Without columns: whether the ends wrap around. Defaults to true. */
  wrap?: boolean;
  /** Where the selected item scrolls to when moved to by key. Defaults to "nearest". */
  scrollBlock?: ScrollLogicalPosition;
  /** Play the "select" sound when the position changes. Defaults to true. */
  sound?: boolean;
  /** Confirm on the selected item: pressed while the key is down, activated when it's released. */
  onActivate?: (index: number) => void;
  /**
   * More actions on top of moving and confirming, e.g. back. Pass a function for actions that
   * depend on the selected item: it gets the position, which the returned list can't provide
   * yet while it's being created.
   */
  actions?: NavigationActions | ((position: number) => NavigationActions);
}

/**
 * Keyboard/gamepad navigation for a list or grid. Pass reactive values as getters.
 * Only moves by key scroll the selected item into view (register items with `itemRef`), so hovering never scrolls.
 */
export function createListNavigation(options: ListNavigationOptions) {
  const { position, set } = createLoop(() => options.count);
  const [pressed, setPressed] = createSignal(false);
  const elements = new Map<number, HTMLElement>();

  const scrollNow = (index: number, behavior: ScrollBehavior) => {
    elements.get(index)?.scrollIntoView({ behavior, block: options.scrollBlock ?? "nearest", inline: "nearest" });
  };

  /**
   * Scrolls item `index` into view once the current update is in: a position just set isn't readable before,
   * and an item just added has no element yet.
   */
  const scrollToIndex = (index: number, behavior: ScrollBehavior = "smooth") => {
    onFlush(() => scrollNow(index, behavior));
  };

  /** Scrolls the selected item into view, after the current update (so right after `set` works too). */
  const scrollToSelected = (behavior: ScrollBehavior = "smooth") => {
    onFlush(() => scrollNow(untrack(position), behavior));
  };

  /** Selects item `index` and scrolls it into view. */
  const select = (index: number, behavior: ScrollBehavior = "smooth") => {
    scrollToIndex(set(index), behavior);
  };

  /**
   * Steps like the arrow keys do, scrolling the new item into view. A held key stops at the ends. An action (key
   * handlers may run from the router's effects), so it reads the list as it is.
   */
  const move = (delta: number, held = false) => {
    const next = untrack(() => nextListPosition(position(), delta, options, held));
    if (next === undefined) return;
    // Smooth scrolling can't keep up with a held key; it would lag behind the selection.
    select(next, held ? "instant" : "smooth");
  };

  /** The actions stepping back and forth, with how far each one moves the selection. */
  const steps = (): [Action, number][] => {
    const columns = options.columns;
    if (columns !== undefined) {
      return [
        ["left", -1],
        ["right", 1],
        ["up", -columns],
        ["down", columns],
      ];
    }
    const [previous, next] = options.keys ?? ["up", "down"];
    return [
      [previous, -1],
      [next, 1],
    ];
  };

  // A held arrow keeps moving, slower than the raw repeat events (every 50 ms) so it can be followed.
  let lastRepeat = 0;
  const repeatMove = (step: number) => {
    const now = performance.now();
    if (now - lastRepeat < LIST_REPEAT_MS) return;
    lastRepeat = now;
    move(step, true);
  };

  useNavigation(() => {
    const extra = options.actions;
    const actions: NavigationActions = { ...(typeof extra === "function" ? extra(position()) : extra) };
    // With one item (or none) there's nowhere to move.
    const movable = options.count > 1;
    for (const [action, step] of steps()) {
      actions[action] = movable ? { down: () => move(step), repeat: () => repeatMove(step) } : null;
    }
    const onActivate = options.onActivate;
    if (onActivate) {
      actions.confirm = {
        down: () => setPressed(true),
        up: () => {
          setPressed(false);
          if (untrack(() => options.count) > 0) onActivate(untrack(position));
        },
        cancel: () => setPressed(false),
      };
    }
    return { layer: options.layer, enabled: options.enabled, actions };
  });

  createEffect(
    position,
    () => {
      if (untrack(() => options.sound) !== false) playSound("select");
    },
    { defer: true },
  );

  /** Registers an item's element for scrolling; pass a reactive index if items can move. -1 skips it. */
  const itemRef = (index: MaybeAccessor<number>) => {
    // Set up here (owned), filled in by the ref callback.
    const [element, setElement] = createSignal<HTMLElement>();
    createEffect(
      () => ({ current: access(index), el: element() }),
      ({ current, el }) => {
        if (current < 0 || !el) return;
        elements.set(current, el);
        return () => {
          if (elements.get(current) === el) elements.delete(current);
        };
      },
    );
    return (el: HTMLElement) => {
      setElement(el);
    };
  };

  return {
    position,
    set,
    pressed,
    isSelected: (index: number) => position() === index,
    move,
    select,
    scrollToIndex,
    scrollToSelected,
    itemRef,
  };
}
