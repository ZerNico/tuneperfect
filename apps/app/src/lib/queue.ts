import { QUEUE_FEATURE, QUEUE_SINGERS_FEATURE, type QueueAction } from "@tuneperfect/webrtc/contracts/game";
import { createContext } from "solid-js";

import { t } from "~/lib/i18n";
import type { GameConnection } from "~/lib/webrtc/game-connection";
import { createGameSurface } from "~/lib/webrtc/surface";

/** The game's song queue, for games listing `QUEUE_FEATURE`. Create it once per lobby (the lobby layout does). */
export function createQueue(connection: GameConnection) {
  const surface = createGameSurface(connection, {
    feature: QUEUE_FEATURE,
    watch: (game, signal) => game.queue.watch(undefined, { signal }),
    act: (game, action: QueueAction) => game.queue.act(action),
    label: "Queue",
    failedMessage: () => t("queue.failed"),
  });
  return {
    ...surface,
    /** Whether the game takes singers with a request and lets full control change any row's (`QUEUE_SINGERS_FEATURE`). */
    singers: () => !!connection.features()?.includes(QUEUE_SINGERS_FEATURE),
  };
}

type Queue = ReturnType<typeof createQueue>;
export const QueueContext = createContext<Queue>();
