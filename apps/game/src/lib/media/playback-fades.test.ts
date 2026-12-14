import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FADE_S, PlaybackFades } from "./playback-fades";
import { fakeGraph } from "./test-doubles";

describe("PlaybackFades", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("fades in to the target level", () => {
    const { graph, param } = fakeGraph(() => 10);
    const fades = new PlaybackFades(graph.gain);
    fades.setTarget(0.8);
    param.calls = [];
    fades.fadeIn();
    expect(param.calls).toEqual(["cancel @10", "set 0 @10", `ramp 0.8 @${10 + FADE_S}`]);
  });

  it("starts a fade out at once when the end is already within it", () => {
    const { graph, param } = fakeGraph();
    const fades = new PlaybackFades(graph.gain);
    fades.scheduleFadeOut(9, 10);
    expect(param.calls).toContain(`ramp 0 @${FADE_S}`);
  });

  it("doesn't fade past the end", () => {
    const { graph, param } = fakeGraph();
    const fades = new PlaybackFades(graph.gain);
    fades.scheduleFadeOut(20, 10);
    vi.runAllTimers();
    expect(param.linearRampToValueAtTime).not.toHaveBeenCalled();
  });

  it("replaces a scheduled fade out and drops it on reset", () => {
    const { graph, param } = fakeGraph();
    const fades = new PlaybackFades(graph.gain);
    fades.scheduleFadeOut(0, 10);
    fades.scheduleFadeOut(0, 20);
    expect(vi.getTimerCount()).toBe(1);
    fades.reset();
    vi.runAllTimers();
    expect(param.linearRampToValueAtTime).not.toHaveBeenCalled();
  });

  it("does nothing without a gain", () => {
    const fades = new PlaybackFades(undefined);
    fades.setTarget(1);
    fades.fadeIn();
    fades.scheduleFadeOut(0, 1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
