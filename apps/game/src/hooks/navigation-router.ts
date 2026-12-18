import { createMemo, createRoot, createSignal } from "solid-js";

/**
 * The input router behind `useNavigation`, without the DOM: presses (down, hold, repeat, up, cancel) and the
 * listeners they go to. Kept apart from the keyboard and gamepad wiring so it can be tested on its own.
 */

export type NavigationEvent = {
  origin: "gamepad" | "keyboard" | "remote";
  originalKey: string;
  modifiers?: string[];
  action:
    | "left"
    | "right"
    | "up"
    | "down"
    | "back"
    | "confirm"
    | "search"
    | "filter"
    | "library"
    | "favorite"
    | "song-search"
    | "song-filter"
    | "song-random"
    | "playlist-import"
    | "page-up"
    | "page-down"
    | "previous-artist"
    | "next-artist"
    | "queue-song"
    | "open-queue"
    | "random"
    | "sort-left"
    | "sort-right"
    | "filter-left"
    | "filter-right"
    | "zoom-in"
    | "zoom-out"
    | "joker-1"
    | "joker-2"
    | "skip"
    | "clear"
    | "fullscreen"
    | "instrumental"
    | "menu"
    | "start-random-medley"
    | "unknown";
};

export type Action = NavigationEvent["action"];

export type NavigationHandler = (event: NavigationEvent) => void;

/** A function runs on key down; the object form reacts to other phases of a press too. */
export type ActionHandler =
  | NavigationHandler
  | {
      down?: NavigationHandler;
      /** This and the ones below only for presses whose key down this listener got too. */
      up?: NavigationHandler;
      /** Once, after the key has been held for a moment. */
      hold?: NavigationHandler;
      /** Repeatedly while the key stays held, after `hold`. */
      repeat?: NavigationHandler;
      /**
       * Instead of `up` when a press ends without being released (the window lost focus, a phone
       * went away, or this listener stopped getting input, e.g. a popup opened above it): undo what
       * `down` started, without doing what a release would.
       */
      cancel?: NavigationHandler;
    };

/** Null: the screen has this action, but it does nothing right now (e.g. removing from an empty medley). */
export type NavigationActions = Partial<Record<Action, ActionHandler | null>>;

type Phase = "down" | "up" | "hold" | "repeat" | "cancel";

/** A registered `useNavigation`. Its fields change in place, so what it received survives new action maps. */
export interface Listener {
  layer: number | false;
  enabled: boolean;
  actions: NavigationActions;
  /** Press/action pairs (`serial:action`) whose key down this listener got, with that event. */
  received: Map<string, NavigationEvent>;
}

/** A key, button or stick direction that is held down, with the actions it had when it went down. */
interface Press {
  serial: number;
  origin: NavigationEvent["origin"];
  originalKey: string;
  modifiers?: string[];
  actions: Action[];
  holdTimeout: ReturnType<typeof setTimeout>;
  repeatInterval?: ReturnType<typeof setInterval>;
}

export type PressInput = Pick<Press, "origin" | "originalKey" | "modifiers" | "actions">;

export const HOLD_DELAY = 400;
export const REPEAT_DELAY = 50;

const listeners = new Set<Listener>();
/** Held inputs by source: `key:<code>`, `pad:<gamepad>:<button>`, `axis:<gamepad>:<axis>` or `remote:<user>:<action>`. */
const presses = new Map<string, Press>();
let nextSerial = 0;

/** The layer that gets input right now, read straight from the listeners (not batched). */
const currentTopLayer = () => {
  let top: number | undefined;
  for (const listener of listeners) {
    if (listener.enabled && listener.layer !== false && (top === undefined || listener.layer > top)) {
      top = listener.layer;
    }
  }
  return top ?? 0;
};

const isEligible = (listener: Listener, top: number) =>
  listener.enabled && (listener.layer === false || listener.layer === top);

const eligibleListeners = () => {
  const top = currentTopLayer();
  return [...listeners].filter((listener) => isEligible(listener, top));
};

const handlerFor = (listener: Listener, action: Action, phase: Phase) => {
  const handler = listener.actions[action];
  if (typeof handler === "function") return phase === "down" ? handler : undefined;
  return handler?.[phase];
};

const eventOf = (press: Press, action: Action): NavigationEvent => ({
  origin: press.origin,
  originalKey: press.originalKey,
  modifiers: press.modifiers,
  action,
});

/** Passes a phase of a press to the listeners getting input now. Only key downs start something new. */
const dispatch = (phase: Phase, press: Press) => {
  // Fixed before any handler runs: one that opens a popup mustn't change who gets the rest of this event.
  const targets = eligibleListeners();
  for (const action of press.actions) {
    const key = `${press.serial}:${action}`;
    const event = eventOf(press, action);
    for (const listener of targets) {
      if (phase === "down") {
        if (listener.actions[action] == null) continue;
        listener.received.set(key, event);
      } else if (phase === "up" || phase === "cancel") {
        // A key up only reaches whoever got its key down: releasing the key that closed a popup
        // mustn't also trigger the screen below it.
        if (!listener.received.delete(key)) continue;
      } else if (!listener.received.has(key)) {
        // Hold and repeat too: a popup opening mid-hold doesn't scroll.
        continue;
      }
      handlerFor(listener, action, phase)?.(event);
    }
  }
};

/** Forgets a press without telling listeners. */
const drop = (id: string) => {
  const state = presses.get(id);
  if (!state) return;
  clearTimeout(state.holdTimeout);
  clearInterval(state.repeatInterval);
  presses.delete(id);
  // Listeners that stopped getting input before it ended never see its end.
  for (const listener of listeners) {
    for (const action of state.actions) listener.received.delete(`${state.serial}:${action}`);
  }
};

export function press(id: string, input: PressInput) {
  // The same source going down again (its key up got lost): the old press ends without activating anything.
  cancel(id);

  const state: Press = {
    ...input,
    serial: nextSerial++,
    holdTimeout: setTimeout(() => {
      dispatch("hold", state);
      state.repeatInterval = setInterval(() => dispatch("repeat", state), REPEAT_DELAY);
    }, HOLD_DELAY),
  };
  presses.set(id, state);
  dispatch("down", state);
}

/** Ends a press, passing key up to the listeners that got its key down. */
export function release(id: string) {
  const state = presses.get(id);
  if (!state) return;
  clearTimeout(state.holdTimeout);
  clearInterval(state.repeatInterval);
  dispatch("up", state);
  drop(id);
}

/** Ends a press without a key up, e.g. when the window loses focus mid-press: nothing activates. */
export function cancel(id: string) {
  const state = presses.get(id);
  if (!state) return;
  clearTimeout(state.holdTimeout);
  clearInterval(state.repeatInterval);
  dispatch("cancel", state);
  drop(id);
}

export function isHeld(id: string) {
  return presses.has(id);
}

/** The held presses matching `predicate`, as ids (so ending them while iterating is safe). */
export function heldWhere(predicate: (id: string, origin: NavigationEvent["origin"], modifiers?: string[]) => boolean) {
  return [...presses].filter(([id, state]) => predicate(id, state.origin, state.modifiers)).map(([id]) => id);
}

// Who gets input changes in effects; that is settled once per microtask, after all of them ran.
// Plain data plus a version signal: dispatching must see changes at once, phones and hints only after them.
const [version, setVersion] = createSignal(0);
let settleQueued = false;

/** Cancels what listeners that stopped getting input still hold, and tells the snapshots below. */
const settle = () => {
  settleQueued = false;
  const top = currentTopLayer();
  for (const listener of listeners) {
    if (isEligible(listener, top) || listener.received.size === 0) continue;
    // Their key ups would never come: undo what their key downs started (e.g. a pressed look).
    const held = [...listener.received.values()];
    listener.received.clear();
    for (const event of held) handlerFor(listener, event.action, "cancel")?.(event);
  }
  setVersion((current) => current + 1);
};

const changed = () => {
  if (settleQueued) return;
  settleQueued = true;
  queueMicrotask(settle);
};

export function createListener(): Listener {
  return { layer: 0, enabled: false, actions: {}, received: new Map() };
}

/** Registers `listener` (if it isn't yet) with new options. */
export function updateListener(listener: Listener, options: Pick<Listener, "layer" | "enabled" | "actions">) {
  listener.layer = options.layer;
  listener.enabled = options.enabled;
  listener.actions = options.actions;
  listeners.add(listener);
  changed();
}

/** Unregisters `listener` for good: what it holds is forgotten without calling it (it's going away). */
export function removeListener(listener: Listener) {
  listeners.delete(listener);
  listener.received.clear();
  changed();
}

/** The layer that gets input now (a popup's is above its screen's); 0 when nothing listens. */
export const topLayer = createRoot(() =>
  createMemo(() => {
    version();
    return currentTopLayer();
  }),
);

/**
 * What the current screen offers: the actions of the top layer's listeners (and layer-less ones),
 * true for those that do something right now.
 */
export const activeActions = createRoot(() =>
  createMemo(
    () => {
      version();
      const actions = new Map<Action, boolean>();
      for (const listener of eligibleListeners()) {
        for (const [action, handler] of Object.entries(listener.actions) as [Action, ActionHandler | null][]) {
          actions.set(action, handler != null || (actions.get(action) ?? false));
        }
      }
      return actions;
    },
    {
      equals: (a, b) => a.size === b.size && [...a].every(([action, enabled]) => b.get(action) === enabled),
    },
  ),
);
