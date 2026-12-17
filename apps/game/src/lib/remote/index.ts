import {
  type ActResult,
  type Extras,
  NAV_ACTIONS,
  type Panel,
  type RemoteAction,
  type RemoteState,
} from "@tuneperfect/webrtc/contracts/game";
import { createEffect, createRoot, createSignal, onSettled, runWithOwner, untrack } from "solid-js";

import { type Action, activeActions, cancelRemote, pressRemote, releaseRemote, topLayer } from "~/hooks/navigation";
import { watchState } from "~/lib/utils/watch-state";
import { lobbyStore } from "~/stores/lobby";
import { queueStore } from "~/stores/queue-state";

/**
 * Phones controlling the game (see `remoteContract` in `@tuneperfect/webrtc`).
 *
 * Screens offer phones something to do with `useRemoteSurface`: what each user sees (a panel) and
 * what happens on their actions. The last mounted surface is the one phones talk to. Players with
 * full control (granted in the lobby) also get the game's own buttons: the ones the current
 * screen reacts to (see `useNavigation`'s `actions`). Where a pad is clumsy, screens add extras
 * with `useRemoteExtras` (typing text, picking the song select's sort and filters).
 */

type ExtraAction = Extract<RemoteAction, { surface: string }>;

/** What a screen offers phones with full control on top of the pad. Getters are reactive. */
export interface RemoteExtras {
  /** Like `useNavigation`'s: the extras count while this layer gets input. False: always. Default 0. */
  layer?: number | false;
  /** The TV wants text right now. */
  text?: () => {
    label: string;
    value: string;
    maxLength?: number;
    secret?: boolean;
    set: (value: string) => void;
  } | null;
  /** The song select's sort, filters and actions on the selected song. */
  songs?: () =>
    | (Omit<NonNullable<Extras["songs"]>, "surface" | "favorite" | "queued"> & {
        songActions?: {
          favorite: boolean;
          toggleFavorite: () => void;
          queued: boolean;
          addToQueue: () => void;
        };
        setSort: (sort: string) => ActResult;
        setScope?: (scope: string) => ActResult;
        setFilter: (filter: string, value: string | null) => ActResult;
      })
    | null;
}

export interface RemoteSurface {
  /** What `userId` sees right now; reactive. Null when there's nothing for them here. */
  panel: (userId: string) => { panel: Panel; attention?: boolean } | null;
  act?: (userId: string, action: Exclude<RemoteAction, { type: "nav" } | ExtraAction>) => ActResult;
}

export const NOT_ALLOWED: ActResult = { ok: false, reason: "not-allowed" };
export const STALE: ActResult = { ok: false, reason: "stale" };
export const UNAVAILABLE: ActResult = { ok: false, reason: "unavailable" };
export const OK: ActResult = { ok: true };

// Registries, written once the registering component has settled and again when it goes away (during disposal,
// hence `ownedWrite`).
const [surfaces, setSurfaces] = createSignal<RemoteSurface[]>([], { ownedWrite: true });
const activeSurface = () => surfaces().at(-1);

/** Offers phones `surface` while the calling component is mounted. */
export function useRemoteSurface(surface: RemoteSurface) {
  onSettled(() => {
    setSurfaces((current) => [...current, surface]);
    return () => setSurfaces((current) => current.filter((other) => other !== surface));
  });
}

interface ExtrasRegistration {
  /** Tells mounted extras apart, also two visits of the same screen. */
  id: string;
  extras: RemoteExtras;
}

let nextExtrasId = 0;
const [extrasList, setExtrasList] = createSignal<ExtrasRegistration[]>([], { ownedWrite: true });

/** Offers phones with full control `extras` while the calling component is mounted. */
export function useRemoteExtras(extras: RemoteExtras) {
  const registration = { id: `x${nextExtrasId++}`, extras };
  onSettled(() => {
    setExtrasList((current) => [...current, registration]);
    return () => setExtrasList((current) => current.filter((other) => other !== registration));
  });
}

/** The newest registration of the input layer (or layer-less) offering `kind` right now. */
const extraOf = <K extends "text" | "songs">(kind: K) => {
  const list = extrasList();
  for (let i = list.length - 1; i >= 0; i--) {
    const { id, extras } = list[i]!;
    const layer = extras.layer ?? 0;
    if (layer !== false && layer !== topLayer()) continue;
    const value = extras[kind]?.() as ReturnType<NonNullable<RemoteExtras[K]>> | null | undefined;
    if (value) return { id, value };
  }
  return null;
};

/** Sort and filters work through popups, but never act on the song behind a popup or dialog. */
const songExtras = () => {
  const songs = extraOf("songs");
  if (!songs) return null;
  const actions = topLayer() === 0 && songs.value.song ? songs.value.songActions : undefined;
  return { ...songs, actions };
};

const currentExtras = (): Extras => {
  const text = extraOf("text");
  const songs = songExtras();
  return {
    text: text
      ? {
          surface: text.id,
          label: text.value.label,
          // A password is never sent to phones; they only type a new one.
          value: text.value.secret ? "" : text.value.value,
          maxLength: text.value.maxLength,
          secret: text.value.secret,
        }
      : undefined,
    songs: songs
      ? {
          surface: songs.id,
          sort: songs.value.sort,
          sorts: songs.value.sorts,
          scope: songs.value.scope,
          scopes: songs.value.scopes,
          filters: songs.value.filters,
          song: songs.value.song,
          favorite: songs.actions?.favorite,
          queued: songs.actions?.queued,
        }
      : undefined,
  };
};

const actExtra = (action: ExtraAction): ActResult => {
  if (action.type === "text") {
    const text = extraOf("text");
    if (text?.id !== action.surface) return STALE;
    const { maxLength, set } = text.value;
    set(maxLength === undefined ? action.value : action.value.slice(0, maxLength));
    return OK;
  }
  const songs = songExtras();
  if (songs?.id !== action.surface) return STALE;
  if ("hash" in action) {
    const { actions } = songs;
    if (!actions || songs.value.song?.hash !== action.hash) return STALE;
    if (action.type === "songs.queue") actions.addToQueue();
    else {
      // Desired state: already as asked (another phone or the TV got there first) is done, not toggled back.
      if (actions.favorite !== action.favorite) actions.toggleFavorite();
    }
    return OK;
  }
  if (action.type === "songs.sort") return songs.value.setSort(action.sort);
  if (action.type === "songs.scope") return songs.value.setScope?.(action.scope) ?? UNAVAILABLE;
  return songs.value.setFilter(action.filter, action.value);
};

/** In the lobby and granted full control there, like the phone library and queue check it. */
const hasFullControl = (userId: string) =>
  lobbyStore.remoteControlIds().includes(userId) && queueStore.online().some((user) => user.id === userId);

type NavAction = (typeof NAV_ACTIONS)[number];

/**
 * Whether the screen offers `action` (undefined) and if it does something right now. The contract keeps actions
 * this game no longer has (the medley ones, for older games): they're never offered.
 */
const offered = (action: NavAction) => (activeActions() as ReadonlyMap<string, boolean>).get(action);
const enabled = (action: NavAction): action is Extract<NavAction, Action> => !!offered(action);

/** What a phone with full control can press on this screen: what it offers, minus game-only keys (fullscreen). */
const remoteActions = () =>
  NAV_ACTIONS.flatMap((action) => {
    const state = offered(action);
    return state === undefined ? [] : [{ action, enabled: state }];
  });

/** Where the screen path comes from: registered by the root screen (written while it goes away, hence ownedWrite). */
const [screenSource, setScreenSource] = createSignal<{ read: () => string } | null>(null, { ownedWrite: true });
const screen = () => screenSource()?.read() ?? "";

/** Tells phones which screen the game is on; the root screen calls this with the route's path. */
export function useRemoteScreen(path: () => string) {
  onSettled(() => {
    setScreenSource({ read: path });
    return () => setScreenSource(null);
  });
}

/** What `userId`'s phone shows; reactive. */
function stateFor(userId: string): RemoteState {
  const current = activeSurface()?.panel(userId) ?? null;
  const full = hasFullControl(userId);
  return {
    control: full ? "full" : "none",
    actions: full ? remoteActions() : [],
    screen: screen(),
    panel: current?.panel ?? null,
    attention: current?.attention ?? false,
    extras: full ? currentExtras() : undefined,
  };
}

/** An action from `userId`'s phone. */
export function dispatchRemote(userId: string, action: RemoteAction): ActResult {
  if (action.type === "nav") {
    // A release always goes through, so nothing stays held. It only ends this user's own presses.
    if (action.state === "up") {
      releaseRemote(userId, action.action);
      return OK;
    }
    if (!hasFullControl(userId)) return NOT_ALLOWED;
    // The screen changed since the phone got its buttons.
    if (!enabled(action.action)) return STALE;
    pressRemote(userId, action.action, action.state ?? "tap");
    return OK;
  }
  if ("surface" in action) {
    if (!hasFullControl(userId)) return NOT_ALLOWED;
    return untrack(() => actExtra(action));
  }
  return activeSurface()?.act?.(userId, action) ?? UNAVAILABLE;
}

/** Open watches by user: a phone may briefly have two (reconnecting). */
const watchers = new Map<string, number>();

/** `userId`'s state now and after every change, until `signal` aborts. Changes in between collapse into the latest. */
export async function* watchRemote(userId: string, signal?: AbortSignal): AsyncGenerator<RemoteState> {
  // Losing full control mid-press: the release won't count anymore, so let go now.
  const disposeControl = runWithOwner(null, () =>
    createRoot((dispose) => {
      createEffect(
        () => hasFullControl(userId),
        (full) => {
          if (!full) cancelRemote(userId);
        },
        { defer: true },
      );
      return dispose;
    }),
  );
  watchers.set(userId, (watchers.get(userId) ?? 0) + 1);

  try {
    // Surfaces recompute on unrelated changes; watchState only sends what's actually new.
    // oxlint-disable-next-line solid/reactivity -- watchState tracks it in its own root
    yield* watchState(() => stateFor(userId), { signal });
  } finally {
    disposeControl();
    const left = (watchers.get(userId) ?? 1) - 1;
    if (left > 0) watchers.set(userId, left);
    else {
      watchers.delete(userId);
      // Gone (or in the background): it can't let go of what it holds anymore.
      cancelRemote(userId);
    }
  }
}
