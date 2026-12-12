import { createMemo, createRoot, createSignal, flush } from "solid-js";
import { afterEach, expect, it, vi } from "vitest";

import { follow } from "./follow";

/** A stream the test drives: `push` sends a value, `end` finishes it, `fail` breaks it. */
function stream<T>() {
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

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function setup(onDrop?: string | null) {
  vi.useFakeTimers();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const source = stream<string>();
  const [wanted, setWanted] = createSignal(true);
  const value = createRoot((cleanup) => {
    dispose = cleanup;
    const memo = createMemo<string | null>(() =>
      wanted()
        ? follow(source.open, {
            initial: "initial",
            retryMs: 1000,
            label: "Test",
            ...(onDrop !== undefined ? { onDrop } : {}),
          })
        : "off",
    );
    // Keeps the memo observed, like a component reading it.
    createMemo(() => memo());
    return memo;
  });
  return { ...source, value, setWanted };
}

const settle = async () => {
  await vi.advanceTimersByTimeAsync(0);
  flush();
};

it("shows the initial value right away, then the latest one", async () => {
  const { value, push } = setup();
  flush();
  expect(value()).toBe("initial");
  await settle();
  push("a");
  await settle();
  push("b");
  await settle();
  expect(value()).toBe("b");
});

it("opens the stream again after it ended or failed, keeping the last value without onDrop", async () => {
  const { value, open, push, end, fail } = setup();
  await settle();
  push("a");
  await settle();
  end();
  await settle();
  expect(value()).toBe("a");
  expect(open).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1000);
  expect(open).toHaveBeenCalledTimes(2);
  fail(new Error("broken"));
  await settle();
  await vi.advanceTimersByTimeAsync(1000);
  expect(open).toHaveBeenCalledTimes(3);
});

it("shows onDrop while the stream is down", async () => {
  const { value, push, end } = setup(null);
  await settle();
  push("a");
  await settle();
  end();
  await settle();
  expect(value()).toBeNull();
});

it("closes the stream when the memo runs again, and never retries after disposal", async () => {
  const { value, open, opened, setWanted, end } = setup();
  await settle();
  setWanted(false);
  await settle();
  expect(value()).toBe("off");
  expect(opened[0]?.aborted).toBe(true);

  setWanted(true);
  await settle();
  expect(open).toHaveBeenCalledTimes(2);
  end();
  await settle();
  dispose?.();
  dispose = undefined;
  expect(opened[1]?.aborted).toBe(true);
  await vi.advanceTimersByTimeAsync(5000);
  expect(open).toHaveBeenCalledTimes(2);
});
