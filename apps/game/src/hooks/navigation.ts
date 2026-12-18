import { createEventListener } from "@solid-primitives/event-listener";
import { type Accessor, createContext, createEffect, createRoot, createSignal, onCleanup, useContext } from "solid-js";

import { access, type MaybeAccessor } from "~/lib/utils/access";
import { isPrintableKey } from "~/lib/utils/keyboard";

import { createGamepad, type GamepadButton } from "./gamepad";
import {
  type Action,
  cancel,
  createListener,
  heldWhere,
  isHeld,
  type NavigationActions,
  press,
  release,
  removeListener,
  updateListener,
} from "./navigation-router";

export {
  type Action,
  type ActionHandler,
  activeActions,
  type NavigationActions,
  type NavigationEvent,
  type NavigationHandler,
  topLayer,
} from "./navigation-router";

/**
 * Dev only matters here: after a hot update Vite can serve this module under two URLs (with and without
 * `?t=`), so two copies run side by side. The input listeners and the key mode live on the window,
 * so a new copy replaces the old listeners instead of adding a second set that runs every press twice.
 */
const shared = globalThis as typeof globalThis & {
  tuneperfectInput?: () => void;
  tuneperfectKeyMode?: ReturnType<typeof createSignal<"gamepad" | "keyboard">>;
};

export const [keyMode, setKeyMode] = (shared.tuneperfectKeyMode ??= createSignal<"gamepad" | "keyboard">("keyboard"));

/**
 * Whether the subtree below may take input. Something on its way out (a closing popup) stays on screen for its
 * exit animation, but its listeners stop at once.
 */
export const NavigationGate = createContext<Accessor<boolean>>(() => true);

interface UseNavigationOptions {
  layer?: number | false;
  enabled?: boolean;
  /**
   * What this listener does per action. Only the actions listed count as handled: they're what the
   * screen offers right now (see `activeActions`), so build the map from the current state rather
   * than ignoring actions inside a handler. List one that only works at times as null meanwhile, so
   * phones show it disabled instead of rearranging their buttons.
   */
  actions: NavigationActions;
}

const KEY_MAPPINGS = new Map<string, Action[]>([
  ["ArrowLeft", ["left"]],
  ["ArrowRight", ["right"]],
  ["ArrowUp", ["up"]],
  ["ArrowDown", ["down"]],
  ["Escape", ["back"]],
  ["Enter", ["confirm"]],
  [" ", ["confirm"]],
  ["l", ["library"]],
  ["f", ["favorite"]],
  ["q", ["queue-song"]],
  ["u", ["open-queue"]],
  // The generic search/filter actions also create and play playlists. Keep the
  // letter shortcuts in the browser, and S as Skip during a round.
  ["s", ["song-search", "skip"]],
  ["/", ["song-search"]],
  ["Shift+/", ["song-search"]], // e.g. Shift+7 on a German keyboard
  ["Ctrl+f", ["song-search"]],
  ["Meta+f", ["song-search"]],
  ["t", ["song-filter"]],
  ["r", ["song-random"]],
  ["PageUp", ["page-up"]],
  ["PageDown", ["page-down"]],
  ["Shift+ArrowLeft", ["previous-artist"]],
  ["Shift+ArrowRight", ["next-artist"]],
  ["F3", ["search"]],
  ["F4", ["filter"]],
  // Import on the playlists overview: its own action, so phones never get it as their dice button.
  ["F5", ["random", "playlist-import"]],
  ["F6", ["sort-left", "filter-left", "zoom-out"]],
  ["F7", ["sort-right", "filter-right", "zoom-in"]],
  ["F1", ["joker-1"]],
  ["F2", ["joker-2"]],
  ["Backspace", ["clear"]],
  ["Meta+Enter", ["fullscreen"]],
  ["Alt+Enter", ["fullscreen"]],
  ["F11", ["fullscreen"]],
  ["k", ["instrumental"]],
  ["Tab", ["menu"]],
  ["Shift+d", ["start-random-medley"]],
]);

const GAMEPAD_MAPPINGS = new Map<GamepadButton, Action[]>([
  ["DPAD_LEFT", ["left"]],
  ["DPAD_RIGHT", ["right"]],
  ["DPAD_UP", ["up"]],
  ["DPAD_DOWN", ["down"]],
  ["B", ["back"]],
  ["A", ["confirm"]],
  ["RS", ["favorite"]],
  ["START", ["menu"]],
  ["SELECT", ["random", "playlist-import"]],
  ["Y", ["filter"]],
  ["X", ["search", "skip", "clear"]],
  ["LB", ["library", "filter-left", "zoom-out", "joker-1", "instrumental"]],
  ["RB", ["open-queue", "filter-right", "zoom-in", "joker-2"]],
  ["RT", ["queue-song"]],
]);

/** How long a phone's tap counts as held: long enough for press feedback, short of a hold. */
const REMOTE_TAP_MS = 80;
/** A phone's button held longer than this is let go: its release got lost (the phone went away). */
const REMOTE_HOLD_MAX_MS = 10_000;

const getAxisAction = (button: GamepadButton, direction: number): Action | undefined => {
  switch (button) {
    case "L_AXIS_X":
      return direction > 0 ? "right" : "left";
    case "L_AXIS_Y":
      return direction > 0 ? "down" : "up";
    default:
      return undefined;
  }
};

const getKeyInfo = (event: KeyboardEvent): { keyString: string; modifiers: string[] } => {
  const modifiers: string[] = [];
  if (event.ctrlKey) modifiers.push("Ctrl");
  if (event.shiftKey) modifiers.push("Shift");
  if (event.altKey) modifiers.push("Alt");
  if (event.metaKey) modifiers.push("Meta");

  let normalizedKey = event.key;
  if (normalizedKey.length === 1 && normalizedKey >= "A" && normalizedKey <= "Z") {
    normalizedKey = normalizedKey.toLowerCase();
  }

  const keyString = modifiers.length > 0 ? `${modifiers.join("+")}+${normalizedKey}` : normalizedKey;

  return { keyString, modifiers };
};

/** Keys that text fields handle themselves while focused. */
const isInputPassthrough = (event: KeyboardEvent) =>
  (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) &&
  (isPrintableKey(event.key) || ["Backspace", "Delete", "ArrowLeft", "ArrowRight"].includes(event.key));

const cancelWhere = (predicate: (id: string) => boolean) => {
  for (const id of heldWhere(predicate)) cancel(id);
};

// Keyboard and gamepad input for the whole app, set up once (see `shared`).
shared.tuneperfectInput?.();
shared.tuneperfectInput = createRoot((dispose) => {
  createEventListener(document, "keydown", (event) => {
    if (isInputPassthrough(event)) return;

    event.preventDefault();
    if (event.repeat) return;

    setKeyMode("keyboard");

    const { keyString, modifiers } = getKeyInfo(event);
    // By physical key: the key string depends on modifiers, which may change before the keyup.
    press(`key:${event.code || keyString}`, {
      origin: "keyboard",
      originalKey: event.key,
      modifiers: modifiers.length > 0 ? modifiers : undefined,
      actions: KEY_MAPPINGS.get(keyString) ?? ["unknown"],
    });
  });

  createEventListener(document, "keyup", (event) => {
    const id = `key:${event.code || getKeyInfo(event).keyString}`;
    // A key that went down outside a text field is released even if a field has focus now.
    if (!isHeld(id) && isInputPassthrough(event)) return;

    event.preventDefault();
    release(id);

    // macOS sends no keyup for keys released while Cmd is down, so end those with Cmd.
    if (event.key === "Meta") {
      for (const otherId of heldWhere(
        (_, origin, modifiers) => origin === "keyboard" && !!modifiers?.includes("Meta"),
      )) {
        release(otherId);
      }
    }
  });

  // Keyups are lost while the window is in the background.
  createEventListener(window, "blur", () => cancelWhere((id) => id.startsWith("key:")));

  createGamepad({
    onButtonDown: (event) => {
      setKeyMode("gamepad");

      const actions = GAMEPAD_MAPPINGS.get(event.button);
      if (actions) {
        press(`pad:${event.gamepadId}:${event.button}`, {
          origin: "gamepad",
          originalKey: event.button,
          actions,
        });
        return;
      }

      const axisAction = event.direction ? getAxisAction(event.button, event.direction) : undefined;
      if (!axisAction) return;
      const id = `axis:${event.gamepadId}:${event.button}`;
      // The stick flipped to the other side without passing the centre: end the old direction first.
      release(id);
      press(id, { origin: "gamepad", originalKey: event.button, actions: [axisAction] });
    },
    onButtonUp: (event) => {
      release(`pad:${event.gamepadId}:${event.button}`);
      release(`axis:${event.gamepadId}:${event.button}`);
    },
    onDisconnect: (gamepadId) => {
      cancelWhere((id) => id.startsWith(`pad:${gamepadId}:`) || id.startsWith(`axis:${gamepadId}:`));
    },
  });
  return dispose;
});

const remoteReleaseTimers = new Map<string, number>();

const remotePressId = (userId: string, action: string) => `remote:${userId}:${action}`;

/**
 * A button on a phone with full control (see `lib/remote`) going down, or a tap (down and up). It
 * behaves like a key: held, it repeats, and everything reacting on key up works the same. Doesn't
 * change `keyMode`: the key hints stay on what's used at the game itself.
 */
export function pressRemote(userId: string, action: Action, state: "down" | "tap") {
  const id = remotePressId(userId, action);
  window.clearTimeout(remoteReleaseTimers.get(id));
  remoteReleaseTimers.delete(id);
  press(id, { origin: "remote", originalKey: action, actions: [action] });
  remoteReleaseTimers.set(
    id,
    window.setTimeout(
      () => {
        remoteReleaseTimers.delete(id);
        // A tap ends like a key going up. A hold this long lost its release: nothing activates.
        if (state === "tap") release(id);
        else cancel(id);
      },
      state === "tap" ? REMOTE_TAP_MS : REMOTE_HOLD_MAX_MS,
    ),
  );
}

/** A phone's button coming up. Any action name: releasing one that was never pressed does nothing. */
export function releaseRemote(userId: string, action: string) {
  const id = remotePressId(userId, action);
  window.clearTimeout(remoteReleaseTimers.get(id));
  remoteReleaseTimers.delete(id);
  release(id);
}

/**
 * Lets go of everything a phone holds down without activating anything, e.g. when it stops
 * listening or loses full control: its finger didn't come off the button.
 */
export function cancelRemote(userId: string) {
  const prefix = `remote:${userId}:`;
  for (const id of heldWhere((id) => id.startsWith(prefix))) {
    window.clearTimeout(remoteReleaseTimers.get(id));
    remoteReleaseTimers.delete(id);
    cancel(id);
  }
}

/**
 * Listens to navigation actions while the calling component is mounted. Only listeners of the top
 * layer (and layer-less ones, `layer: false`) get input; one that stops getting it (a popup opened
 * above it, it got disabled) has the presses it got cancelled.
 */
export function useNavigation(options: MaybeAccessor<UseNavigationOptions>) {
  const listener = createListener();
  const open = useContext(NavigationGate);

  createEffect(
    () => {
      const current = access(options);
      return { layer: current.layer ?? 0, enabled: current.enabled !== false && open(), actions: current.actions };
    },
    (current) => {
      updateListener(listener, current);
    },
  );

  onCleanup(() => removeListener(listener));
}
