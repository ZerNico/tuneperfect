import type { JSX } from "@solidjs/web";
import { REMOTE_FEATURE, type RemoteAction, type RemoteState } from "@tuneperfect/webrtc/contracts/game";
import { type Accessor, createContext, createMemo, useContext } from "solid-js";

import { follow } from "~/lib/webrtc/follow";
import type { GameConnection } from "~/lib/webrtc/game-connection";
import { connectionStore } from "~/stores/connection";

/**
 * Controlling the game from the phone (see `remoteContract` in `@tuneperfect/webrtc`): the game
 * sends what this user can do right now, the phone sends actions back.
 */
export interface Remote {
  /** Whether the game takes part (older games don't); undefined until it said, or while not connected. */
  supported: Accessor<boolean | undefined>;
  /** The latest state from the game; null until there is one, or while not connected. */
  state: Accessor<RemoteState | null>;
  /** Sends an action. Resolves to whether the game took it; never rejects. */
  act: (action: RemoteAction) => Promise<boolean>;
}

/** How long to wait before following the game again after its stream failed. */
const RETRY_MS = 3000;

/** Follows the game's remote state while connected. Create it once per lobby (the lobby layout does). */
export function createRemote(connection: GameConnection): Remote {
  const client = connection.client;
  // The heartbeat's ping brings the features, no need to ask again
  const supported = () => connection.features()?.includes(REMOTE_FEATURE);
  const state = createMemo<RemoteState | null>((previous) => {
    const game = client();
    if (!game || connectionStore.status() !== "connected") return null;
    // In the background the state just stops updating (and stays); coming back follows the game again.
    if (!connectionStore.visible() || !supported()) return previous ?? null;
    return follow((signal) => game.remote.watch(undefined, { signal }), {
      // What it showed until now stays while the stream opens again, so the controls don't blink.
      initial: previous ?? null,
      retryMs: RETRY_MS,
      label: "Remote",
    });
  });

  const act = async (action: RemoteAction) => {
    const game = client();
    if (!game) return false;
    if (!("state" in action) || action.state !== "up") navigator.vibrate?.(10);
    // Turned down actions need no message: the game's next state shows what's possible instead.
    try {
      return (await game.remote.act(action)).ok;
    } catch (error) {
      console.warn("[Remote] Action failed:", error);
      return false;
    }
  };

  return { supported, state, act };
}

const RemoteContext = createContext<Remote>();

export function RemoteProvider(props: { remote: Remote; children: JSX.Element }) {
  return <RemoteContext value={props.remote}>{props.children}</RemoteContext>;
}

/** Throws outside `RemoteProvider`. */
export function useRemote() {
  return useContext(RemoteContext);
}
