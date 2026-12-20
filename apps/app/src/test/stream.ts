import { vi } from "vitest";

/** A stream the test drives: `push` sends a value, `end` finishes it, `fail` breaks it. */
export function stream<T>() {
  const opened: AbortSignal[] = [];
  let push!: (value: T) => void;
  let end!: () => void;
  let fail!: (error: unknown) => void;
  const open = vi.fn(async (signal: AbortSignal) => {
    opened.push(signal);
    return (async function* () {
      while (!signal.aborted) {
        const next = await new Promise<{ value?: T; done?: boolean }>((resolve, reject) => {
          push = (value) => resolve({ value });
          end = () => resolve({ done: true });
          fail = reject;
          signal.addEventListener("abort", () => resolve({ done: true }), { once: true });
        });
        if (next.done) return;
        yield next.value as T;
      }
    })();
  });
  return { open, opened, push: (value: T) => push(value), end: () => end(), fail: (error: unknown) => fail(error) };
}
