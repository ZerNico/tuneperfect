import { createSignal, onSettled } from "solid-js";

// Not ~/hooks/navigation: importing it sets up the input listeners, which phone handlers don't need.
import { topLayer } from "~/hooks/navigation-router";

/**
 * Where phones with full control may start the queue: a screen that offers starting it on the TV (the song select,
 * the playlists and the score screen) registers its own queue actions while it's mounted. Elsewhere (in a round,
 * the lobby, settings) phones can't start anything.
 */
export interface QueueStarter {
  /** Whether starting makes sense on this screen right now (e.g. the score reveal has finished). Always without it. */
  enabled?: () => boolean;
  loading: () => boolean;
  next: () => unknown;
  medley: () => unknown;
}

// Written once the screen has settled and again while it goes away (during disposal, hence `ownedWrite`).
const [starters, setStarters] = createSignal<QueueStarter[]>([], { ownedWrite: true });

/** Lets phones with full control start the queue while the calling screen is mounted. */
export function useRemoteQueueStart(starter: QueueStarter) {
  onSettled(() => {
    setStarters((current) => [...current, starter]);
    return () => setStarters((current) => current.filter((other) => other !== starter));
  });
}

/** The screen's queue actions, when it can start the queue now: never behind a popup or dialog. */
export function queueStarter() {
  const starter = starters().at(-1);
  return starter && topLayer() === 0 && (starter.enabled?.() ?? true) && !starter.loading() ? starter : undefined;
}
