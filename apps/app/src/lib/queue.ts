import { QUEUE_FEATURE, type QueueAction } from "@tuneperfect/webrtc/contracts/game";
import { createContext } from "solid-js";

import { t } from "~/lib/i18n";
import type { GameConnection } from "~/lib/webrtc/game-connection";
import { createGameSurface } from "~/lib/webrtc/surface";

/**
 * The game's song queue. Only songs follows this surface. Older hosts keep their existing read-only song browser.
 * Create it once per lobby (the lobby layout does).
 */
export function createQueue(connection: GameConnection) {
  return createGameSurface(connection, {
    feature: QUEUE_FEATURE,
    watch: (game, signal) => game.queue.watch(undefined, { signal }),
    act: (game, action: QueueAction) => game.queue.act(action),
    label: "Queue",
    failedMessage: () => t("queue.failed"),
  });
}

export type Queue = ReturnType<typeof createQueue>;
export const QueueContext = createContext<Queue>();
