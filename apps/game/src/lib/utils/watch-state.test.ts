import { createRoot, createSignal, flush } from "solid-js";
import { describe, expect, it } from "vitest";

import { watchState } from "./watch-state";

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("watchState", () => {
  it("sends the current value, then changes, collapsing the ones not taken yet", async () => {
    const [count, setCount] = createRoot(() => createSignal(0));
    const stream = watchState(count);

    expect((await stream.next()).value).toBe(0);

    setCount(1);
    flush();
    setCount(2);
    flush();
    expect((await stream.next()).value).toBe(2);

    setCount(3);
    expect((await stream.next()).value).toBe(3);
    await stream.return(undefined);
  });

  it("skips values equal by key", async () => {
    const [state, setState] = createRoot(() => createSignal({ name: "a" }));
    const stream = watchState(state);
    expect((await stream.next()).value).toEqual({ name: "a" });

    setState({ name: "a" });
    flush();
    setState({ name: "b" });
    flush();
    expect((await stream.next()).value).toEqual({ name: "b" });
    await stream.return(undefined);
  });

  it("ends when the signal aborts and stops tracking", async () => {
    let reads = 0;
    const [count, setCount] = createRoot(() => createSignal(0));
    const controller = new AbortController();
    const stream = watchState(
      () => {
        reads++;
        return count();
      },
      { signal: controller.signal },
    );
    expect((await stream.next()).value).toBe(0);

    const next = stream.next();
    controller.abort();
    expect(await next).toEqual({ done: true, value: undefined });

    const before = reads;
    setCount(5);
    flush();
    await tick();
    expect(reads).toBe(before);
  });
});
