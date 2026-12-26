import { report } from "~/lib/report";

/** How long to wait before subscribing again after a stream broke off, growing up to the max. */
const RETRY_MS = 100;
const MAX_RETRY_MS = 2000;

/** Receives a native stream's events until the returned function is called; subscribes again if it breaks off. */
export function subscribeStream<T>(
  open: (signal: AbortSignal) => Promise<AsyncIterable<T>>,
  onEvent: (event: T) => void,
): () => void {
  const controller = new AbortController();
  const { signal } = controller;

  void (async () => {
    let retryMs = RETRY_MS;
    while (!signal.aborted) {
      try {
        for await (const event of await open(signal)) {
          if (signal.aborted) return;
          onEvent(event);
          retryMs = RETRY_MS;
        }
      } catch (error) {
        if (signal.aborted) return;
        console.warn("A native stream broke off, subscribing again:", error);
        report("microphones.stream", error);
      }
      await new Promise((resolve) => setTimeout(resolve, retryMs));
      retryMs = Math.min(retryMs * 2, MAX_RETRY_MS);
    }
  })();

  return () => controller.abort();
}
