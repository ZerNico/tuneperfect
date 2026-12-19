import type { GameClient } from "@tuneperfect/webrtc/contracts/game";
import { createMemo } from "solid-js";

import { notify } from "~/lib/toast";
import { follow } from "~/lib/webrtc/follow";
import type { GameConnection } from "~/lib/webrtc/game-connection";
import { connectionStore } from "~/stores/connection";

/** How long to wait before following the game again after its stream failed. */
const RETRY_MS = 3000;

/**
 * Something on the game that phones follow and change (the queue, the library): only games listing `feature` answer.
 * The state follows the game while connected and stays as it was in the background. An action vibrates when the game
 * took it and says `failedMessage` when it didn't.
 */
export function createGameSurface<State, Action, Result extends { ok: boolean }>(
  connection: GameConnection,
  options: {
    feature: string;
    watch: (game: GameClient, signal: AbortSignal) => Promise<AsyncIterable<State>>;
    act: (game: GameClient, action: Action) => Promise<Result>;
    /** For the console. */
    label: string;
    failedMessage: () => string;
  },
) {
  const supported = () => !!connection.features()?.includes(options.feature);
  const state = createMemo<State | null>((previous) => {
    if (!supported() || connectionStore.status() !== "connected") return null;
    if (!connectionStore.visible()) return previous ?? null;
    const game = connection.client();
    if (!game) return null;
    return follow((signal) => options.watch(game, signal), {
      initial: previous ?? null,
      onDrop: null,
      retryMs: RETRY_MS,
      label: options.label,
    });
  });

  async function act(action: Action): Promise<Result | undefined> {
    const game = connection.client();
    if (!game || !supported()) return;
    // While the stream reconnects the game's state is missing: say the action failed instead of doing nothing.
    if (state()) {
      try {
        const result = await options.act(game, action);
        if (result.ok) {
          navigator.vibrate?.(10);
          return result;
        }
      } catch (error) {
        console.warn(`[${options.label}] Action failed:`, error);
      }
    }
    notify({ message: options.failedMessage(), intent: "error" });
  }

  return { supported, state, act };
}
