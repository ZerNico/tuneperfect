import { report } from "~/lib/report";
import { beatToMs } from "~/lib/ultrastar/bpm";
import { findSmartPreviewPosition } from "~/lib/ultrastar/preview";
import type { LocalSong } from "~/lib/ultrastar/song";
import { withVoices } from "~/lib/ultrastar/song-voices";

import { type PlaybackGraph, replayGainFactor } from "./audio-graph";
import { PlaybackClock, STEPPED_SOURCE } from "./playback-clock";
import { PlaybackFades } from "./playback-fades";
import { isOutOfSync, playInSync, VideoPlayError } from "./video-sync";

/** How often the song's end (`#END`) is checked for, in ms. */
const END_CHECK_MS = 100;

/** The files to play. */
export interface PlaybackSource {
  song: LocalSong | null;
  audioUrl: string | undefined;
  videoUrl: string | undefined;
}

/** The files each element can play through, or the video failed on. */
export interface LoadState {
  audio?: string;
  video?: string;
  videoFailed?: string;
}

/** Read when playback starts, seeks or resyncs: settings that don't restart anything when they change. */
export interface PlaybackOptions {
  mode: "play" | "preview";
  useFades: boolean;
  outputLatencyMs: number;
}

export interface PlaybackEvents {
  /** The song can play through: once per song. */
  onReady?: () => void;
  onEnded?: () => void;
  /** The song's media can't be played (the video only counts when there's no audio). */
  onError?: () => void;
  /** The video failed while there's audio: the song goes on without it. */
  onVideoFailed?: (url: string) => void;
  /** `play()` was refused. Playback stays stopped until it's asked for again or the source changes. */
  onPlayFailed?: (error: unknown) => void;
}

/** What playback uses of a media element: enough for a stand-in in tests. */
export type MediaElement = Pick<
  HTMLMediaElement,
  | "currentTime"
  | "duration"
  | "paused"
  | "muted"
  | "volume"
  | "error"
  | "play"
  | "pause"
  | "load"
  | "getAttribute"
  | "removeAttribute"
  | "addEventListener"
  | "removeEventListener"
> & { src: string };

export function isVideoActive(source: PlaybackSource, loaded: LoadState): boolean {
  return !!source.videoUrl && loaded.videoFailed !== source.videoUrl;
}

/** Whether every file the source needs can play through. */
export function isSourceReady(source: PlaybackSource, loaded: LoadState): boolean {
  if (!source.song) return false;
  const video = isVideoActive(source, loaded);
  if (!source.audioUrl && !video) return false;
  if (source.audioUrl && loaded.audio !== source.audioUrl) return false;
  if (video && loaded.video !== source.videoUrl) return false;
  return true;
}

/**
 * Plays a song's audio and video elements: loading, starting once both are ready, keeping them in sync,
 * fades, the end, switching to the instrumental at the same position. Plain code, driven by `setSource`
 * and `setPlaying`; the elements and graph are owned by the caller, which disposes the controller.
 *
 * Every start is a session with its own `AbortSignal`: stopping aborts it, so a start still on its
 * way (the context resuming, `play()` pending, a delayed video start) gives up instead of acting late.
 */
export class PlaybackController {
  private source: PlaybackSource = { song: null, audioUrl: undefined, videoUrl: undefined };
  private loaded: LoadState = {};
  private wanted = false;
  /** Asked to play, but it ended or failed to start: not started again until asked again or the source changes. */
  private held = false;
  private session: AbortController | undefined;
  /** Started for real (`play()` went through), not just asked to. */
  private started = false;
  /** Only the first play of a song fades in, not resuming after a pause or a switch to the instrumental. */
  private fadedIn = false;
  private announced: LocalSong | null = null;
  /** The position while the audio switches files (it's 0 until the new one has loaded). */
  private preservedTime: number | undefined;
  /** Going back to `preservedTime` once the new file has loaded. */
  private pendingRestore: { time: number } | undefined;
  private volume = 1;
  private readonly fades: PlaybackFades;
  private readonly clock = new PlaybackClock(undefined, STEPPED_SOURCE);
  private lastRawTime = Number.NaN;
  private readonly lifetime = new AbortController();

  constructor(
    private readonly audio: MediaElement,
    private readonly video: MediaElement,
    private readonly graph: PlaybackGraph,
    private readonly options: () => PlaybackOptions,
    private readonly events: PlaybackEvents = {},
  ) {
    this.fades = new PlaybackFades(graph.gain);
    const signal = this.lifetime.signal;

    audio.addEventListener("canplaythrough", () => this.loadedFile("audio", audio.getAttribute("src")), { signal });
    video.addEventListener("canplaythrough", () => this.loadedFile("video", video.getAttribute("src")), { signal });
    audio.addEventListener("ended", () => this.finish(), { signal });
    video.addEventListener("ended", () => !this.source.audioUrl && this.finish(), { signal });
    audio.addEventListener("error", () => this.audioFailed(), { signal });
    video.addEventListener("error", () => this.videoFailed(), { signal });
  }

  get isPlaying() {
    return this.started;
  }

  get isVideoActive() {
    return isVideoActive(this.source, this.loaded);
  }

  /**
   * The files to play. A new song starts over: stopped, at the start, fading in again. A new audio file
   * for the same song (the instrumental) keeps the position. `signal` ends this source's pending work,
   * like restoring that position once the new file has loaded.
   */
  setSource(next: PlaybackSource, signal: AbortSignal) {
    const previous = this.source;
    this.source = next;
    const newSong = previous.song !== next.song;

    if (newSong) {
      this.stop();
      this.held = false;
      this.fadedIn = false;
      for (const element of [this.audio, this.video]) {
        if (element.getAttribute("src")) element.currentTime = 0;
      }
      this.fades.setTarget(this.targetGain());
      this.fades.reset();
    }

    if (previous.audioUrl !== next.audioUrl) {
      this.held = false;
      // The song's position from what played it: the audio, or a video carrying the soundtrack (a video-only song
      // with an instrumental file).
      const time = this.preservedTime ?? (previous.audioUrl ? this.audio.currentTime : this.video.currentTime);
      this.preservedTime = undefined;
      this.loaded = { ...this.loaded, audio: undefined };
      this.load(this.audio, next.audioUrl);
      if (!newSong && next.audioUrl) {
        this.restoreAfterLoad(time, signal);
      } else if (!newSong && this.isVideoActive) {
        // Back to the video's own sound: the video is the song's clock again.
        this.video.currentTime = time;
      }
    } else if (newSong) {
      // The same file for another song: it's loaded already, and was just rewound.
      this.preservedTime = undefined;
    }

    if (previous.videoUrl !== next.videoUrl) {
      this.loaded = { ...this.loaded, video: undefined, videoFailed: undefined };
      this.load(this.video, next.videoUrl);
    }

    this.applyVideoVolume();
    this.update();
  }

  /** Whether playback is wanted. It starts once the source is ready. */
  setPlaying(wanted: boolean) {
    if (wanted === this.wanted) return;
    this.wanted = wanted;
    this.held = false;
    this.update();
  }

  /** The output volume, 0–1 (replay gain comes on top). */
  setVolume(volume: number) {
    this.volume = volume;
    this.fades.setTarget(this.targetGain());
    this.applyVideoVolume();
  }

  /** The song's position in s. `smooth` evens out an audio element's stalls and jumps. */
  currentTime(smooth = false): number {
    if (this.preservedTime !== undefined) return this.preservedTime;
    const source = this.timeSource();
    const raw = source?.currentTime ?? 0;
    if (!smooth) return raw;

    this.clock.setRunning(!!source && !source.paused);
    if (raw !== this.lastRawTime) {
      this.lastRawTime = raw;
      this.clock.sample(raw);
    }
    return this.clock.position();
  }

  duration(): number {
    return this.timeSource()?.duration ?? 0;
  }

  seek(time: number) {
    if (!this.source.song) return;
    if (this.preservedTime !== undefined) this.preservedTime = time;
    this.clock.seek(time);

    const video = this.isVideoActive;
    if (this.source.audioUrl && video && this.session) {
      // Synced again from the new position: a video starting later than the audio (negative video gap) waits for
      // its start from there, and one that should already run starts now. Restarting drops the old delayed start.
      this.stop();
      this.audio.currentTime = time;
      this.video.currentTime = Math.max(0, time + this.videoOffset());
      this.update();
    } else if (this.source.audioUrl) {
      this.audio.currentTime = time;
      if (video) this.video.currentTime = time + this.videoOffset();
    } else if (video) {
      this.video.currentTime = time;
    }
  }

  /** Puts the video back in step with the audio (macOS stops the video while the window is hidden, not the audio). */
  resync() {
    const signal = this.session?.signal;
    if (!signal || !this.started || !this.source.audioUrl || !this.isVideoActive) return;
    const offset = this.videoOffset();
    if (!isOutOfSync(this.audio, this.video, offset)) return;
    playInSync(this.audio, this.video, offset, signal).catch((error: unknown) => {
      if (!signal.aborted) console.warn("Failed to resync video on focus:", error);
    });
  }

  /** Stops everything and lets go of the media now instead of whenever the elements are collected. */
  dispose() {
    this.lifetime.abort();
    this.stop();
    this.preservedTime = undefined;
    this.graph.dispose();
    for (const element of [this.audio, this.video]) {
      element.removeAttribute("src");
      element.load();
    }
  }

  private targetGain() {
    const song = this.source.song;
    return this.volume * replayGainFactor(song?.replayGainTrackGain, song?.replayGainTrackPeak);
  }

  /** The video is only heard when there's no separate audio. */
  private applyVideoVolume() {
    const muted = !!this.source.audioUrl;
    this.video.muted = muted;
    this.video.volume = muted ? 0 : this.volume;
  }

  /** Where the video is relative to the audio, in s (see `videoTimeFor`). */
  private videoOffset() {
    return (this.source.song?.videoGap ?? 0) / 1000 - this.options().outputLatencyMs / 1000;
  }

  /** The audio drives the time, a video only when there's no audio. */
  private timeSource(): MediaElement | undefined {
    if (this.source.audioUrl) return this.audio;
    return this.isVideoActive ? this.video : undefined;
  }

  private load(element: MediaElement, url: string | undefined) {
    if (url) {
      element.src = url;
    } else {
      element.removeAttribute("src");
      element.load();
    }
  }

  /**
   * Goes back to `time` once the new audio file has loaded. Done by `loadedFile`, before the file counts
   * as loaded, so playback resumes there. Dropped when `signal` aborts (another switch or song); the
   * position itself is kept for the next switch, which still has to start from there.
   */
  private restoreAfterLoad(time: number, signal: AbortSignal) {
    if (signal.aborted) return;
    this.preservedTime = time;
    const restore = { time };
    this.pendingRestore = restore;
    signal.addEventListener(
      "abort",
      () => {
        if (this.pendingRestore === restore) this.pendingRestore = undefined;
      },
      { once: true },
    );
  }

  private loadedFile(kind: "audio" | "video", url: string | null) {
    if (!url) return;
    if (kind === "audio" && url === this.source.audioUrl && this.pendingRestore) {
      // `preservedTime`, not the time at the switch: a seek while loading moves it.
      this.audio.currentTime = this.preservedTime ?? this.pendingRestore.time;
      this.pendingRestore = undefined;
      this.preservedTime = undefined;
    }
    this.loaded = { ...this.loaded, [kind]: url };
    this.update();
  }

  private audioFailed() {
    // Errors of a removed source (no song) or a replaced one aren't the song's.
    const failed = this.audio.getAttribute("src");
    if (!failed || failed !== this.source.audioUrl) return;
    console.error("Failed to play audio:", mediaErrorMessage(this.audio));
    report("song.play", { name: `MediaError ${this.audio.error?.code ?? 0}` });
    this.events.onError?.();
  }

  private videoFailed() {
    const failed = this.video.getAttribute("src");
    if (!failed || failed !== this.source.videoUrl) return;
    this.loaded = { ...this.loaded, videoFailed: failed };

    report(this.source.audioUrl ? "video.play" : "song.play", { name: `MediaError ${this.video.error?.code ?? 0}` });
    if (this.source.audioUrl) {
      console.warn("Failed to play video:", mediaErrorMessage(this.video));
      this.events.onVideoFailed?.(failed);
    } else {
      console.error("Failed to play video:", mediaErrorMessage(this.video));
      this.events.onVideoFailed?.(failed);
      this.events.onError?.();
    }
    this.update();
  }

  /** Starts or stops to match what's wanted and possible. */
  private update() {
    const ready = isSourceReady(this.source, this.loaded);
    const song = this.source.song;
    if (ready && song && song !== this.announced) {
      this.announced = song;
      this.events.onReady?.();
    }

    const play = this.wanted && ready && !this.held;
    if (play && !this.session) void this.start();
    else if (!play && this.session) this.stop();
  }

  private stop() {
    this.session?.abort();
    this.session = undefined;
    this.started = false;
    this.fades.cancelFadeOut();
    this.audio.pause();
    this.video.pause();
  }

  /** The song reached its end: stops, and reports it once. */
  private finish() {
    if (this.held && !this.session) return;
    this.stop();
    this.held = true;
    queueMicrotask(() => this.events.onEnded?.());
  }

  private async start() {
    const song = this.source.song;
    if (!song) return;
    const session = new AbortController();
    this.session = session;
    const { signal } = session;
    const audio = this.source.audioUrl ? this.audio : undefined;
    const video = this.isVideoActive ? this.video : undefined;

    this.monitorEnd(song, signal);

    await this.graph.resume();
    if (signal.aborted) return;

    const { mode, useFades } = this.options();
    const offset = this.videoOffset();
    try {
      const startMs = mode === "preview" ? previewStartMs(song) : song.start || 0;
      if (startMs) {
        if (audio && audio.currentTime === 0) audio.currentTime = startMs / 1000;
        if (video && video.currentTime === 0) video.currentTime = Math.max(0, startMs / 1000 + offset);
      }

      if (!this.fadedIn) {
        this.fadedIn = true;
        if (useFades) this.fades.fadeIn();
      }

      if (audio && video) await playInSync(audio, video, offset, signal);
      else if (audio) await audio.play();
      else if (video) await video.play();
      if (signal.aborted) return;

      this.started = true;
      if (useFades && song.end) this.fades.scheduleFadeOut(this.currentTime(), song.end / 1000);
    } catch (error) {
      // Stopped while starting (the play() promise rejects then): nothing went wrong.
      if (signal.aborted) return;
      // Not half started (e.g. the video without the audio).
      this.stop();
      if (error instanceof VideoPlayError && this.source.audioUrl && this.source.videoUrl) {
        // Like a broken video file: the song goes on without it.
        console.warn("Failed to play video:", error.cause);
        report("video.play", error.cause);
        this.loaded = { ...this.loaded, videoFailed: this.source.videoUrl };
        this.events.onVideoFailed?.(this.source.videoUrl);
        this.update();
        return;
      }
      // The song itself can't play: the round has to know, or it would wait for it forever.
      this.held = true;
      console.error("Failed to start playback:", error);
      report("song.play", error);
      this.events.onPlayFailed?.(error);
      this.events.onError?.();
    }
  }

  private monitorEnd(song: LocalSong, signal: AbortSignal) {
    const end = song.end;
    if (!end) return;
    const interval = setInterval(() => {
      if (this.currentTime() >= end / 1000) this.finish();
    }, END_CHECK_MS);
    signal.addEventListener("abort", () => clearInterval(interval), { once: true });
  }
}

/** Where a preview starts, in ms: the set start, else the chorus as found in the notes, else before the first note. */
export function previewStartMs(song: LocalSong): number {
  if (song.previewStart !== null) return Math.max(0, song.previewStart);

  const withNotes = withVoices(song);
  const videoGapS = (song.videoGap ?? 0) / 1000;
  const previewGap = videoGapS < 0 ? videoGapS : 0;

  const smart = findSmartPreviewPosition(withNotes);
  if (smart !== null) return Math.max(0, (smart + previewGap) * 1000);

  const firstNote = withNotes.voices[0]?.phrases[0]?.notes[0];
  if (!firstNote) return 0;
  return Math.max(0, (beatToMs(withNotes, firstNote.startBeat) / 1000 - 2 + previewGap) * 1000);
}

function mediaErrorMessage(element: MediaElement): string {
  const error = element.error;
  if (!error) return "Unknown media error";

  const messages: Record<number, string> = {
    1: "Media playback was aborted",
    2: "Network error occurred while loading media",
    3: "Media decoding error occurred",
    4: "Media format not supported",
  };
  const message = messages[error.code] ?? "Unknown media error";
  return error.message ? `${message} (${error.message})` : message;
}
