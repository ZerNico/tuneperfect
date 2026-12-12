import { vi } from "vitest";

import type { LocalSong } from "~/lib/ultrastar/song";

import type { GainParam, PlaybackGraph } from "./audio-graph";
import type { MediaElement } from "./playback-controller";

/** Stand-ins for media elements and Web Audio, for the playback tests. */

type PlayOutcome = "play" | "reject" | "pending";

export class FakeMedia extends EventTarget implements MediaElement {
  currentTime = 0;
  duration = Number.NaN;
  paused = true;
  muted = false;
  volume = 1;
  error: MediaError | null = null;
  /** What the next `play()` calls do. */
  outcome: PlayOutcome = "play";
  /** Settles the `play()` calls left pending. */
  pending: { resolve: () => void; reject: (error: unknown) => void }[] = [];
  private attributes = new Map<string, string>();

  get src() {
    return this.attributes.get("src") ?? "";
  }

  set src(url: string) {
    this.attributes.set("src", url);
    this.currentTime = 0;
    this.paused = true;
  }

  getAttribute(name: string) {
    return this.attributes.get(name) ?? null;
  }

  removeAttribute(name: string) {
    this.attributes.delete(name);
  }

  load = vi.fn();

  play = vi.fn((): Promise<void> => {
    if (this.outcome === "reject") return Promise.reject(new DOMException("Not allowed", "NotAllowedError"));
    if (this.outcome === "play") {
      this.paused = false;
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      this.pending.push({
        resolve: () => {
          this.paused = false;
          resolve();
        },
        reject,
      });
    });
  });

  pause = vi.fn(() => {
    this.paused = true;
    // Like a browser: a pause rejects the play() calls still on their way.
    for (const { reject } of this.pending.splice(0)) reject(new DOMException("Paused", "AbortError"));
  });

  emit(type: string) {
    this.dispatchEvent(new Event(type));
  }
}

export class FakeGainParam implements GainParam {
  value = 1;
  calls: string[] = [];

  setValueAtTime = vi.fn((value: number, time: number) => {
    this.value = value;
    this.calls.push(`set ${value} @${time}`);
    return this as unknown as AudioParam;
  });

  linearRampToValueAtTime = vi.fn((value: number, time: number) => {
    this.calls.push(`ramp ${value} @${time}`);
    return this as unknown as AudioParam;
  });

  cancelScheduledValues = vi.fn((time: number) => {
    this.calls.push(`cancel @${time}`);
    return this as unknown as AudioParam;
  });
}

export function fakeGraph(now = () => 0) {
  const param = new FakeGainParam();
  const graph = {
    gain: { param, now },
    resume: vi.fn(async () => {}),
    dispose: vi.fn(),
  } satisfies PlaybackGraph;
  return { graph, param };
}

export function fakeSong(overrides: Partial<LocalSong> = {}): LocalSong {
  return {
    audioUrl: "song.mp3",
    instrumentalUrl: null,
    videoUrl: null,
    start: null,
    end: null,
    videoGap: 0,
    previewStart: null,
    replayGainTrackGain: null,
    replayGainTrackPeak: null,
    voices: [],
    voiceCount: 0,
    ...overrides,
  } as unknown as LocalSong;
}

/** Lets pending promise continuations run. */
export async function settle() {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}
