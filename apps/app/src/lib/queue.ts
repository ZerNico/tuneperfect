import { QUEUE_FEATURE, type QueueAction, type QueueState } from "@tuneperfect/webrtc/contracts/game";
import { createContext, createMemo } from "solid-js";

import { useGameClient, useGameFeatures } from "~/contexts/game-client";
import { t } from "~/lib/i18n";
import { notify } from "~/lib/toast";
import { follow } from "~/lib/webrtc/follow";
import { connectionStore } from "~/stores/connection";

/** Only songs follows this surface. Older hosts keep their existing read-only song browser. */
export function createQueue() {
  const client = useGameClient();
  const features = useGameFeatures();
  const supported = () => features()?.includes(QUEUE_FEATURE);
  const state = createMemo<QueueState | null>((previous) => {
    if (!supported() || connectionStore.status() !== "connected") return null;
    if (!connectionStore.visible()) return previous ?? null;
    const game = client();
    return follow((signal) => game.queue.watch(undefined, { signal }), {
      initial: previous ?? null,
      onDrop: null,
      retryMs: 3000,
      label: "Queue",
    });
  });
  async function act(action: QueueAction) {
    if (!supported() || !state()) return;
    try {
      const result = await client().queue.act(action);
      if (result.ok) {
        navigator.vibrate?.(10);
        return;
      }
    } catch (error) {
      console.warn("[Queue] Action failed:", error);
    }
    notify({ message: t("queue.failed"), intent: "error" });
  }
  return { client, supported, state, act };
}

export const QueueContext = createContext<ReturnType<typeof createQueue>>();
