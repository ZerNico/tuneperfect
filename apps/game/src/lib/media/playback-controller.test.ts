import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { LocalSong } from "~/lib/ultrastar/song";

import { isSourceReady, type PlaybackOptions, PlaybackController, type PlaybackSource } from "./playback-controller";
import { FADE_S } from "./playback-fades";
import { FakeMedia, fakeGraph, fakeSong, settle } from "./test-doubles";

function setup(options: Partial<PlaybackOptions> = {}) {
  const audio = new FakeMedia();
  const video = new FakeMedia();
  const { graph, param } = fakeGraph();
  const events = {
    onReady: vi.fn(),
    onEnded: vi.fn(),
    onError: vi.fn(),
    onVideoFailed: vi.fn(),
    onPlayFailed: vi.fn(),
  };
  const controller = new PlaybackController(
    audio,
    video,
    graph,
    () => ({ mode: "play", useFades: false, outputLatencyMs: 0, ...options }),
    events,
  );

  // Like the component's source effect: each source gets a signal, aborted when the next one comes.
  let current: AbortController | undefined;
  const show = (song: LocalSong | null, { instrumental = false } = {}) => {
    current?.abort();
    current = new AbortController();
    const source: PlaybackSource = {
      song,
      audioUrl: (instrumental && song?.instrumentalUrl) || song?.audioUrl || undefined,
      videoUrl: song?.videoUrl || undefined,
    };
    controller.setSource(source, current.signal);
  };

  return { audio, video, graph, param, events, controller, show };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("isSourceReady", () => {
  const song = fakeSong();

  it("needs every file the source plays", () => {
    const source = { song, audioUrl: "a.mp3", videoUrl: "v.mp4" };
    expect(isSourceReady(source, { audio: "a.mp3" })).toBe(false);
    expect(isSourceReady(source, { audio: "a.mp3", video: "v.mp4" })).toBe(true);
    // A failed video isn't waited for.
    expect(isSourceReady(source, { audio: "a.mp3", videoFailed: "v.mp4" })).toBe(true);
  });

  it("isn't ready with nothing to play", () => {
    expect(isSourceReady({ song: null, audioUrl: "a.mp3", videoUrl: undefined }, { audio: "a.mp3" })).toBe(false);
    expect(isSourceReady({ song, audioUrl: undefined, videoUrl: "v.mp4" }, { videoFailed: "v.mp4" })).toBe(false);
  });
});

describe("PlaybackController", () => {
  it("starts once the files can play through, and reports that once per song", async () => {
    const { audio, events, controller, show } = setup();
    const song = fakeSong();
    show(song);
    controller.setPlaying(true);
    await settle();
    expect(audio.play).not.toHaveBeenCalled();

    audio.emit("canplaythrough");
    await settle();
    expect(audio.play).toHaveBeenCalledTimes(1);
    expect(controller.isPlaying).toBe(true);

    audio.emit("canplaythrough");
    expect(events.onReady).toHaveBeenCalledTimes(1);
  });

  it("isn't playing when play() fails, and doesn't retry until asked again", async () => {
    const { audio, events, controller, show } = setup();
    audio.outcome = "reject";
    show(fakeSong());
    audio.emit("canplaythrough");
    controller.setPlaying(true);
    await settle();

    expect(controller.isPlaying).toBe(false);
    expect(events.onPlayFailed).toHaveBeenCalledTimes(1);
    // The round has to hear about it: it would wait for the song forever.
    expect(events.onError).toHaveBeenCalledTimes(1);
    expect(audio.pause).toHaveBeenCalled();

    // Another load event doesn't start it again by itself.
    audio.emit("canplaythrough");
    await settle();
    expect(audio.play).toHaveBeenCalledTimes(1);

    audio.outcome = "play";
    controller.setPlaying(false);
    controller.setPlaying(true);
    await settle();
    expect(controller.isPlaying).toBe(true);
  });

  it("goes on without the video when only the video refuses to start", async () => {
    const { audio, video, events, controller, show } = setup();
    video.outcome = "reject";
    show(fakeSong({ videoUrl: "v.mp4" }));
    audio.emit("canplaythrough");
    video.emit("canplaythrough");
    controller.setPlaying(true);
    await settle();

    expect(events.onVideoFailed).toHaveBeenCalledWith("v.mp4");
    expect(events.onPlayFailed).not.toHaveBeenCalled();
    expect(events.onError).not.toHaveBeenCalled();
    expect(controller.isPlaying).toBe(true);
    expect(audio.paused).toBe(false);
    expect(video.paused).toBe(true);
  });

  it("reports the song as failed when a video-only song refuses to start", async () => {
    const { video, events, controller, show } = setup();
    video.outcome = "reject";
    show(fakeSong({ audioUrl: null, videoUrl: "v.mp4" }));
    video.emit("canplaythrough");
    controller.setPlaying(true);
    await settle();

    expect(controller.isPlaying).toBe(false);
    expect(events.onPlayFailed).toHaveBeenCalledTimes(1);
    expect(events.onError).toHaveBeenCalledTimes(1);
  });

  it("drops a start still on its way when the source changes", async () => {
    const { audio, events, controller, show } = setup();
    audio.outcome = "pending";
    show(fakeSong({ audioUrl: "a.mp3" }));
    audio.emit("canplaythrough");
    controller.setPlaying(true);
    await settle();
    expect(audio.pending).toHaveLength(1);

    show(fakeSong({ audioUrl: "b.mp3" }));
    await settle();
    // The old play() was rejected by the pause: not a failure, and not playing.
    expect(events.onPlayFailed).not.toHaveBeenCalled();
    expect(controller.isPlaying).toBe(false);
  });

  it("drops a start still on its way when paused, even if play() resolves anyway", async () => {
    const { audio, graph, controller, show } = setup();
    let resume!: () => void;
    graph.resume.mockImplementation(() => new Promise<void>((resolve) => (resume = resolve)));
    show(fakeSong());
    audio.emit("canplaythrough");
    controller.setPlaying(true);
    controller.setPlaying(false);
    resume();
    await settle();

    expect(audio.play).not.toHaveBeenCalled();
    expect(controller.isPlaying).toBe(false);
  });

  it("keeps the position when switching to the instrumental of the same song", async () => {
    const { audio, controller, show } = setup();
    const song = fakeSong({ audioUrl: "vocals.mp3", instrumentalUrl: "inst.mp3" });
    show(song);
    audio.emit("canplaythrough");
    controller.setPlaying(true);
    await settle();
    audio.currentTime = 42;

    show(song, { instrumental: true });
    expect(audio.src).toBe("inst.mp3");
    expect(controller.isPlaying).toBe(false);
    // While the new file loads, the time stays where it was (the element is at 0).
    expect(controller.currentTime()).toBe(42);

    audio.emit("canplaythrough");
    await settle();
    expect(audio.currentTime).toBe(42);
    expect(controller.isPlaying).toBe(true);
  });

  it("keeps a seek made while the instrumental loads", async () => {
    const { audio, controller, show } = setup();
    const song = fakeSong({ audioUrl: "vocals.mp3", instrumentalUrl: "inst.mp3" });
    show(song);
    audio.emit("canplaythrough");
    controller.setPlaying(true);
    await settle();
    audio.currentTime = 10;

    show(song, { instrumental: true });
    controller.seek(35);
    expect(controller.currentTime()).toBe(35);

    audio.emit("canplaythrough");
    await settle();
    expect(audio.currentTime).toBe(35);
  });

  it("starts another song from the beginning", async () => {
    const { audio, controller, show } = setup();
    show(fakeSong({ audioUrl: "a.mp3" }));
    audio.emit("canplaythrough");
    audio.currentTime = 42;

    show(fakeSong({ audioUrl: "b.mp3" }));
    audio.emit("canplaythrough");
    await settle();
    expect(audio.currentTime).toBe(0);
    expect(controller.currentTime()).toBe(0);
  });

  it("forgets a pending position when another song comes before the file loaded", async () => {
    const { audio, controller, show } = setup();
    const song = fakeSong({ audioUrl: "vocals.mp3", instrumentalUrl: "inst.mp3" });
    show(song);
    audio.emit("canplaythrough");
    audio.currentTime = 42;
    show(song, { instrumental: true });

    show(fakeSong({ audioUrl: "inst.mp3" }));
    audio.emit("canplaythrough");
    expect(audio.currentTime).toBe(0);
    expect(controller.currentTime()).toBe(0);
  });

  it("keeps the position across two quick switches", async () => {
    const { audio, controller, show } = setup();
    const song = fakeSong({ audioUrl: "vocals.mp3", instrumentalUrl: "inst.mp3" });
    show(song);
    audio.emit("canplaythrough");
    audio.currentTime = 42;

    show(song, { instrumental: true });
    show(song);
    expect(controller.currentTime()).toBe(42);
    audio.emit("canplaythrough");
    expect(audio.currentTime).toBe(42);
  });

  it("fades in on the first start of a song only, and out to end with the song", async () => {
    vi.useFakeTimers();
    const { audio, param, controller, show } = setup({ useFades: true });
    show(fakeSong({ end: 20_000 }));
    audio.emit("canplaythrough");
    controller.setPlaying(true);
    await settle();

    expect(param.calls).toContain(`ramp 1 @${FADE_S}`);
    param.calls = [];

    // Silent at the end: the fade out starts FADE_S before it.
    await vi.advanceTimersByTimeAsync(20_000 - FADE_S * 1000 - 1);
    expect(param.calls).not.toContain(`ramp 0 @${FADE_S}`);
    await vi.advanceTimersByTimeAsync(1);
    expect(param.calls).toContain(`ramp 0 @${FADE_S}`);

    // Resuming doesn't fade in again.
    param.calls = [];
    controller.setPlaying(false);
    controller.setPlaying(true);
    await settle();
    expect(param.calls.some((call) => call.startsWith("ramp 1"))).toBe(false);
  });

  it("cancels the fade out when paused", async () => {
    vi.useFakeTimers();
    const { audio, param, controller, show } = setup({ useFades: true });
    show(fakeSong({ end: 20_000 }));
    audio.emit("canplaythrough");
    controller.setPlaying(true);
    await settle();
    controller.setPlaying(false);
    param.calls = [];

    await vi.advanceTimersByTimeAsync(30_000);
    expect(param.calls).toEqual([]);
  });

  it("doesn't fade without fades", async () => {
    const { audio, param, controller, show } = setup({ useFades: false });
    show(fakeSong({ end: 20_000 }));
    audio.emit("canplaythrough");
    controller.setPlaying(true);
    await settle();
    expect(param.linearRampToValueAtTime).not.toHaveBeenCalled();
  });

  it("applies volume and replay gain", () => {
    const { param, controller, show } = setup();
    show(fakeSong({ replayGainTrackGain: -6.0206, replayGainTrackPeak: null }));
    controller.setVolume(0.5);
    expect(param.value).toBeCloseTo(0.25);
  });

  it("reports the end once, at the song's #END", async () => {
    vi.useFakeTimers();
    const { audio, events, controller, show } = setup();
    show(fakeSong({ end: 1000 }));
    audio.emit("canplaythrough");
    controller.setPlaying(true);
    await settle();

    audio.currentTime = 1;
    await vi.advanceTimersByTimeAsync(500);
    audio.emit("ended");
    await settle();

    expect(events.onEnded).toHaveBeenCalledTimes(1);
    expect(audio.paused).toBe(true);
    expect(controller.isPlaying).toBe(false);
  });

  it("reports the end of the audio file", async () => {
    const { audio, events, controller, show } = setup();
    show(fakeSong());
    audio.emit("canplaythrough");
    controller.setPlaying(true);
    await settle();
    audio.emit("ended");
    audio.emit("ended");
    await settle();
    expect(events.onEnded).toHaveBeenCalledTimes(1);
  });

  it("goes on without a failed video when there's audio", async () => {
    const { audio, video, events, controller, show } = setup();
    show(fakeSong({ videoUrl: "v.mp4" }));
    audio.emit("canplaythrough");
    controller.setPlaying(true);
    video.emit("error");
    await settle();

    expect(events.onVideoFailed).toHaveBeenCalledWith("v.mp4");
    expect(events.onError).not.toHaveBeenCalled();
    expect(controller.isPlaying).toBe(true);
  });

  it("reports a failed video when it's all there is", () => {
    const { video, events, show } = setup();
    show(fakeSong({ audioUrl: null as unknown as string, videoUrl: "v.mp4" }));
    video.emit("error");
    expect(events.onError).toHaveBeenCalledTimes(1);
  });

  it("ignores errors of a source that was removed", () => {
    const { audio, events, show } = setup();
    show(fakeSong());
    show(null);
    audio.emit("error");
    expect(events.onError).not.toHaveBeenCalled();
  });

  it("stops everything when disposed", async () => {
    vi.useFakeTimers();
    const { audio, graph, events, controller, show } = setup({ useFades: true });
    show(fakeSong({ end: 20_000 }));
    audio.emit("canplaythrough");
    controller.setPlaying(true);
    await settle();

    controller.dispose();
    expect(audio.paused).toBe(true);
    expect(audio.getAttribute("src")).toBeNull();
    expect(audio.load).toHaveBeenCalled();
    expect(graph.dispose).toHaveBeenCalled();

    // No listeners or timers left.
    audio.currentTime = 30;
    await vi.advanceTimersByTimeAsync(30_000);
    audio.emit("ended");
    audio.emit("error");
    await settle();
    expect(events.onEnded).not.toHaveBeenCalled();
    expect(events.onError).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("PlaybackController with a video", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it("starts the video in sync with the audio, allowing for the gap and the output latency", async () => {
    const { audio, video, controller, show } = setup({ outputLatencyMs: 100 });
    show(fakeSong({ videoUrl: "v.mp4", videoGap: 500, start: 10_000 }));
    audio.emit("canplaythrough");
    video.emit("canplaythrough");
    controller.setPlaying(true);
    await settle();

    expect(audio.currentTime).toBe(10);
    expect(video.currentTime).toBeCloseTo(10.4);
    expect(video.play).toHaveBeenCalled();
    expect(video.muted).toBe(true);
  });

  it("starts a video that begins later once it's due", async () => {
    const { audio, video, controller, show } = setup();
    show(fakeSong({ videoUrl: "v.mp4", videoGap: -2000 }));
    audio.emit("canplaythrough");
    video.emit("canplaythrough");
    controller.setPlaying(true);
    await settle();

    expect(audio.play).toHaveBeenCalled();
    expect(video.play).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2000);
    expect(video.play).toHaveBeenCalled();
  });

  it("doesn't start the late video after a pause", async () => {
    const { audio, video, controller, show } = setup();
    show(fakeSong({ videoUrl: "v.mp4", videoGap: -2000 }));
    audio.emit("canplaythrough");
    video.emit("canplaythrough");
    controller.setPlaying(true);
    await settle();
    controller.setPlaying(false);

    await vi.advanceTimersByTimeAsync(5000);
    expect(video.play).not.toHaveBeenCalled();
  });

  it("starts a late video right away after a seek past its start", async () => {
    const { audio, video, controller, show } = setup();
    show(fakeSong({ videoUrl: "v.mp4", videoGap: -10_000 }));
    audio.emit("canplaythrough");
    video.emit("canplaythrough");
    controller.setPlaying(true);
    await settle();
    await vi.advanceTimersByTimeAsync(1000);
    audio.currentTime = 1;

    // A skip to 20 s: the video should be at 10 s and running, not waiting out the first start's 9 s left.
    controller.seek(20);
    await settle();
    expect(audio.currentTime).toBe(20);
    expect(video.currentTime).toBe(10);
    expect(video.paused).toBe(false);
    expect(controller.isPlaying).toBe(true);
  });

  it("still waits for a late video after a seek before its start", async () => {
    const { audio, video, controller, show } = setup();
    show(fakeSong({ videoUrl: "v.mp4", videoGap: -10_000 }));
    audio.emit("canplaythrough");
    video.emit("canplaythrough");
    controller.setPlaying(true);
    await settle();

    controller.seek(4);
    await settle();
    expect(video.play).not.toHaveBeenCalled();
    // Starts 6 s later, from the new position (not 10 s after the first start).
    await vi.advanceTimersByTimeAsync(5900);
    expect(video.play).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(video.play).toHaveBeenCalled();
  });

  it("keeps the position of a video-only song switching to its instrumental and back", async () => {
    const { audio, video, controller, show } = setup();
    const song = fakeSong({ audioUrl: null, videoUrl: "v.mp4", instrumentalUrl: "inst.mp3" });
    show(song);
    video.emit("canplaythrough");
    controller.setPlaying(true);
    await settle();
    video.currentTime = 60;

    show(song, { instrumental: true });
    expect(controller.currentTime()).toBe(60);
    audio.emit("canplaythrough");
    await settle();
    expect(audio.currentTime).toBe(60);
    expect(controller.isPlaying).toBe(true);

    audio.currentTime = 75;
    show(song);
    expect(video.currentTime).toBe(75);
    expect(controller.currentTime()).toBe(75);
  });

  it("resyncs a video that fell behind", async () => {
    const { audio, video, controller, show } = setup();
    show(fakeSong({ videoUrl: "v.mp4" }));
    audio.emit("canplaythrough");
    video.emit("canplaythrough");
    controller.setPlaying(true);
    await settle();

    audio.currentTime = 30;
    video.currentTime = 12;
    controller.resync();
    await settle();
    expect(video.currentTime).toBe(30);
  });
});
