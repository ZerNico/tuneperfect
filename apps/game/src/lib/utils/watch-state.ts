import { createEffect, createRoot, runWithOwner } from "solid-js";

interface WatchStateOptions<T> {
  /** Ends the stream. Without it, it ends when the consumer stops (`return()` / leaving a `for await`). */
  signal?: AbortSignal;
  /** Values with the same key count as unchanged and aren't sent again. Defaults to their JSON. */
  key?: (value: T) => string;
}

/**
 * Solid state as a stream (the other direction from `from()`): the value of `read` now and after every change,
 * until the signal aborts or the consumer stops. Changes the consumer hasn't taken yet collapse into the latest,
 * and equal values (by `key`) aren't sent twice.
 */
export async function* watchState<T>(read: () => T, options: WatchStateOptions<T> = {}): AsyncGenerator<T> {
  const { signal, key = JSON.stringify } = options;
  let pending: { value: T } | undefined;
  let sent: string | undefined;
  let wake: (() => void) | undefined;

  // Its own root, apart from whatever owner the caller had: the stream's consumer decides when it ends.
  const dispose = runWithOwner(null, () =>
    createRoot((dispose) => {
      createEffect(
        () => {
          const value = read();
          // Keyed in the compute, so a store read for the key is tracked too.
          return { value, key: key(value) };
        },
        (current) => {
          if (current.key === sent) return;
          sent = current.key;
          pending = { value: current.value };
          wake?.();
        },
      );
      return dispose;
    }),
  );
  const onAbort = () => wake?.();
  signal?.addEventListener("abort", onAbort);

  try {
    for (;;) {
      if (signal?.aborted) return;
      if (!pending) {
        await new Promise<void>((resolve) => (wake = resolve));
        wake = undefined;
        continue;
      }
      const next = pending.value;
      pending = undefined;
      yield next;
    }
  } finally {
    signal?.removeEventListener("abort", onAbort);
    dispose();
  }
}
