import { from } from "solid-js";

interface FollowOptions<I> {
  /** Shown right away, while the stream opens (and opens again), so following never holds the screen. */
  initial: I;
  /** Shown when the stream failed or ended, until it's open again; without it the last state stays. */
  onDrop?: I;
  /** Wait before opening the stream again after it failed or ended while still wanted. */
  retryMs: number;
  /** For the console when the stream fails. */
  label: string;
}

/**
 * Follows a stream of states from the game (an oRPC event iterator) as a Solid value: return it from a memo. The
 * memo running again (what it read changed) or going away closes the stream. Only the latest state counts, so this
 * is for snapshots, never for events that must all arrive (signaling, pitch frames).
 *
 * The game may end a stream or drop it while the connection stays up: it's opened again after `retryMs`.
 */
export function follow<T, I = T>(
  open: (signal: AbortSignal) => Promise<AsyncIterable<T>>,
  options: FollowOptions<I>,
): AsyncIterable<T | I> {
  return from<T | I>((next) => {
    const controller = new AbortController();
    const { signal } = controller;
    let retry: ReturnType<typeof setTimeout> | undefined;

    next(options.initial);

    const watch = async () => {
      try {
        for await (const value of await open(signal)) {
          if (signal.aborted) return;
          next(value);
        }
      } catch (error) {
        if (!signal.aborted) console.warn(`[${options.label}] Stopped following the game:`, error);
      }
      if (signal.aborted) return;
      if ("onDrop" in options) next(options.onDrop as I);
      retry = setTimeout(() => void watch(), options.retryMs);
    };
    void watch();

    return () => {
      controller.abort();
      clearTimeout(retry);
    };
  });
}
