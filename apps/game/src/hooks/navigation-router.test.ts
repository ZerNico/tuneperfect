import { flush } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  activeActions,
  cancel,
  createListener,
  HOLD_DELAY,
  type Listener,
  type NavigationActions,
  press,
  release,
  removeListener,
  REPEAT_DELAY,
  topLayer,
  updateListener,
} from "./navigation-router";

const listeners: Listener[] = [];
const listen = (actions: NavigationActions, layer: number | false = 0, enabled = true) => {
  const listener = createListener();
  updateListener(listener, { layer, enabled, actions });
  listeners.push(listener);
  return listener;
};
const key = (id: string, ...actions: Parameters<typeof press>[1]["actions"]) =>
  press(id, { origin: "keyboard", originalKey: id, actions });
/** Lets the router settle who gets input (it does so once per microtask), then the signals. */
const settle = async () => {
  await Promise.resolve();
  flush();
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  for (const id of ["a", "b"]) cancel(id);
  for (const listener of listeners.splice(0)) removeListener(listener);
  vi.useRealTimers();
});

describe("navigation router", () => {
  it("passes down, hold, repeat and up to the listener that got the key down", () => {
    const calls: string[] = [];
    listen({
      confirm: {
        down: () => calls.push("down"),
        hold: () => calls.push("hold"),
        repeat: () => calls.push("repeat"),
        up: () => calls.push("up"),
      },
    });

    key("a", "confirm");
    vi.advanceTimersByTime(HOLD_DELAY + REPEAT_DELAY * 2);
    release("a");
    vi.advanceTimersByTime(REPEAT_DELAY * 2);

    expect(calls).toEqual(["down", "hold", "repeat", "repeat", "up"]);
  });

  it("only gives input to the top layer and layer-less listeners", async () => {
    const calls: string[] = [];
    listen({ back: () => calls.push("screen") }, 0);
    listen({ back: () => calls.push("popup") }, 1);
    listen({ back: () => calls.push("global") }, false);
    // Disabled listeners don't count for the top layer.
    listen({ back: () => calls.push("disabled") }, 5, false);

    key("a", "back");
    expect(calls).toEqual(["popup", "global"]);

    await settle();
    expect(topLayer()).toBe(1);
  });

  it("doesn't pass a release to a listener that didn't get the key down", () => {
    const calls: string[] = [];
    const popup = listen({ confirm: { up: () => calls.push("popup up") } }, 1);
    key("a", "confirm");

    // The popup closes before the key comes up: the screen below must not activate.
    removeListener(popup);
    listen({ confirm: { up: () => calls.push("screen up") } }, 0);
    release("a");

    expect(calls).toEqual([]);
  });

  it("cancels what a listener holds when it stops getting input", async () => {
    const calls: string[] = [];
    listen({
      confirm: { down: () => calls.push("down"), up: () => calls.push("up"), cancel: () => calls.push("cancel") },
    });
    key("a", "confirm");

    // A popup opens above it mid-press.
    listen({ back: () => {} }, 1);
    await settle();
    release("a");

    expect(calls).toEqual(["down", "cancel"]);
  });

  it("cancels a press that goes down again without its release", () => {
    const calls: string[] = [];
    listen({
      confirm: { down: () => calls.push("down"), up: () => calls.push("up"), cancel: () => calls.push("cancel") },
    });

    key("a", "confirm");
    key("a", "confirm");
    release("a");

    expect(calls).toEqual(["down", "cancel", "down", "up"]);
  });

  it("keeps a press across new action maps of the same listener", () => {
    const calls: string[] = [];
    const listener = listen({ confirm: { up: () => calls.push("old") } });
    key("a", "confirm");
    updateListener(listener, { layer: 0, enabled: true, actions: { confirm: { up: () => calls.push("new") } } });
    release("a");

    expect(calls).toEqual(["new"]);
  });

  it("publishes the active actions, null ones as disabled", async () => {
    listen({ left: () => {}, right: null }, 0);
    listen({ back: () => {} }, false);
    listen({ confirm: () => {} }, 0, false);
    await settle();

    expect(Object.fromEntries(activeActions())).toEqual({ left: true, right: false, back: true });
  });

  it("sends each mapped action of a key to the listeners handling it", () => {
    const calls: string[] = [];
    listen({ "sort-left": () => calls.push("sort"), "joker-1": null });
    key("b", "sort-left", "filter-left", "joker-1");
    release("b");

    expect(calls).toEqual(["sort"]);
  });
});
