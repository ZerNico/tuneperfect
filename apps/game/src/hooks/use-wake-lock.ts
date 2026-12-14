import { createEventListener } from "@solid-primitives/event-listener";
import { createEffect, createMemo, createSignal } from "solid-js";

/** Keeps the screen on while the game is visible, from the first interaction on (Chromium wants one). */
export function useWakeLock() {
  const [interacted, setInteracted] = createSignal(false);
  const [visible, setVisible] = createSignal(!document.hidden);
  // The wanted state, apart from the lock's lifetime: the effect below holds a lock exactly while it's true.
  const shouldStayAwake = createMemo(() => interacted() && visible());

  createEffect(shouldStayAwake, (active) => {
    if (!active || !("wakeLock" in navigator)) return;

    let lock: WakeLockSentinel | undefined;
    let ended = false;
    navigator.wakeLock
      .request("screen")
      .then((sentinel) => {
        // Hidden again (or unmounted) while the request was on its way.
        if (ended) void sentinel.release();
        else lock = sentinel;
      })
      .catch((error: unknown) => {
        // NotAllowedError: the page isn't allowed or visible right now; the next change tries again.
        if (!(error instanceof Error && error.name === "NotAllowedError")) {
          console.error("Failed to request wake lock:", error);
        }
      });

    return () => {
      ended = true;
      lock?.release().catch((error: unknown) => console.error("Failed to release wake lock:", error));
    };
  });

  // Chromium releases the lock itself when the page is hidden; it's requested again once it's back.
  createEventListener(document, "visibilitychange", () => setVisible(!document.hidden));

  const interact = () => setInteracted(true);
  createEventListener(document, "click", interact, { once: true });
  createEventListener(document, "keydown", interact, { once: true });
  createEventListener(document, "touchstart", interact, { once: true });
}
