import { DEFAULT_PHONE_DELAY_MS } from "@tuneperfect/webrtc/contracts/game";

import type { RecordingLease } from "~/lib/audio/recorder";
import { beatToMs, beatToMsWithoutGap, msToBeat, msToBeatWithoutGap } from "~/lib/ultrastar/bpm";
import type { Song } from "~/lib/ultrastar/song";
import { createEmptyStats, type PlayerSelection, type PlayerStats, type Score } from "~/stores/round";
import type { Microphone } from "~/stores/settings";

import type { LivePitch, LivePitchSources } from "./live-pitch";
import type { Difficulty } from "./pitch";
import type { NoteEvent } from "./player-context";
import { createPlayerSession, type PhraseRatingEvent, type PlayerSession } from "./player-session";
import { quietSpans, type SongSpan } from "./room-gate";

/** A finished round's scores and stats per player slot, as plain data. */
export interface RoundResult {
  scores: Score[];
  stats: PlayerStats[];
}

/** One frame of the song's playback: song time `songMs` (as it's heard) at `perfMs`. */
export interface PlaybackFrame {
  perfMs: number;
  songMs: number;
}

/** Where the round's voices come from: native mics by recording position, phones with what their room gate needs. */
export interface RoundSources extends LivePitchSources {
  phones: readonly { player: number; userId: string; color: string; quiet: SongSpan[]; notes: SongSpan[] }[];
}

/** What the round publishes per player, as it happens (the Solid adapter turns it into state). */
export interface RoundPresenter {
  score?: (player: number, score: Score) => void;
  scoredBeat?: (player: number, beat: number) => void;
  note?: (player: number, event: NoteEvent) => void;
  phrase?: (player: number, event: PhraseRatingEvent) => void;
  /** A phone's mic delay moved. */
  delay?: (player: number, ms: number) => void;
}

export type WiredMicrophone = Extract<Microphone, { kind: "wired" }>;

export interface RoundSessionOptions {
  song: Song;
  /** The round's player slots, as plain data (an empty slot is `undefined`). */
  players: readonly (PlayerSelection | undefined)[];
  difficulty: Difficulty;
  /** The voices, live: the native pitch stream and phones, or a simulated singer. */
  livePitch: (setup: {
    sources: RoundSources;
    /** Each player's mic delay before a phone has measured its own. */
    delays: readonly number[];
    onPhoneDelay: (player: number, ms: number) => void;
  }) => LivePitch;
  /** Starts recording the wired mics (in the order of `sources.native`). Without it, nothing records. */
  record?: (microphones: WiredMicrophone[]) => RecordingLease;
  /** Tells the phones they're singing; returns what ends it. */
  singOnPhones?: (phones: RoundSources["phones"]) => () => void;
  presenter?: RoundPresenter;
  /**
   * Development: the per-beat pitch requests scoring used before, scored on the side to compare
   * (see `scoring-comparison`). Resolves with a pitch per player slot.
   */
  legacyPitches?: (request: {
    windowMs: number;
    askedMs: number;
    sources: RoundSources;
    delays: readonly number[];
  }) => Promise<readonly (number | null)[]>;
}

export type RoundState = "idle" | "starting" | "running" | "finishing" | "finished" | "disposed";

const DISPOSED = Symbol("disposed");

/** The round's voices: which players record natively and which sing on their phones. */
export function roundSources(song: Song, players: readonly (PlayerSelection | undefined)[]): RoundSources {
  const native: number[] = [];
  const phones: RoundSources["phones"][number][] = [];
  // Rests inside a phrase count too. The TV plays both voices, but only the singer's own
  // pitched notes should prompt them to change their distance from the phone.
  const voices = players.some((p) => p?.phone)
    ? song.voices.map((voice) =>
        voice.phrases.flatMap((phrase) =>
          phrase.notes.map((note) => ({
            start: beatToMs(song, note.startBeat),
            end: beatToMs(song, note.startBeat + note.length),
            pitched: note.type === "Normal" || note.type === "Golden",
          })),
        ),
      )
    : [];
  const allNotes = voices
    .flat()
    .map(({ start, end }): SongSpan => [start, end])
    .toSorted((a, b) => a[0] - b[0]);
  const quiet = quietSpans(allNotes);
  for (const [player, selection] of players.entries()) {
    if (!selection) continue;
    if (!selection.phone) {
      native.push(player);
      continue;
    }
    phones.push({
      player,
      userId: selection.phone.userId,
      color: selection.microphone.color,
      quiet,
      notes: (voices[selection.voice] ?? [])
        .filter((note) => note.pitched)
        .map(({ start, end }): SongSpan => [start, end]),
    });
  }
  return { native, phones };
}

/**
 * A round being sung, with no UI in it: the clock, the voices (recording lease, phones, live
 * pitch), every player's scoring and the round's lifecycle. `tick` advances it from the song's
 * playback, `finish` resolves once every beat is scored, `dispose` lets go of everything.
 * What the lanes draw goes out through the presenter.
 */
export class RoundSession {
  readonly song: Song;
  readonly players: readonly (PlayerSelection | undefined)[];
  readonly sources: RoundSources;

  #state: RoundState = "idle";
  #paused = false;
  #ms = 0;
  #perfMs = 0;
  /** Set by `finish`: where the song ends, and the clock then (the heard clock runs on to that end). */
  #ending: { endMs: number; perfMs: number; songMs: number } | undefined;
  #beat = 0;
  readonly #options: RoundSessionOptions;
  readonly #delays: readonly number[];
  readonly #livePitch: LivePitch;
  readonly #sessions: (PlayerSession | undefined)[];
  #lease: RecordingLease | undefined;
  #stopSinging: (() => void) | undefined;
  #finishing: Promise<RoundResult | undefined> | undefined;
  readonly #disposal: Promise<typeof DISPOSED>;
  #resolveDisposal!: (value: typeof DISPOSED) => void;
  // Development comparison: a slow response must not overwrite a newer one.
  #pitchTick: number | undefined;
  #latestPitchRequest = 0;
  #appliedPitchRequest = 0;

  constructor(options: RoundSessionOptions) {
    this.#options = options;
    this.song = options.song;
    this.players = options.players;
    this.sources = roundSources(options.song, options.players);
    this.#disposal = new Promise((resolve) => {
      this.#resolveDisposal = resolve;
    });
    this.#delays = options.players.map((player) => {
      const mic = player?.microphone;
      return mic?.kind === "phone" ? DEFAULT_PHONE_DELAY_MS : (mic?.delay ?? 0);
    });
    this.#livePitch = options.livePitch({
      sources: this.sources,
      delays: this.#delays,
      onPhoneDelay: (player, ms) => options.presenter?.delay?.(player, ms),
    });

    const { presenter } = options;
    const compare = options.legacyPitches !== undefined;
    this.#sessions = options.players.map((selection, index) =>
      selection
        ? createPlayerSession({
            index,
            song: options.song,
            voice: options.song.voices[selection.voice],
            difficulty: options.difficulty,
            timeline: () => this.#livePitch.timeline(index),
            streamTimeout: () => this.#livePitch.timeout(index),
            micDelay: () => this.micDelay(index),
            events: presenter && {
              score: (score) => presenter.score?.(index, score),
              scoredBeat: (beat) => presenter.scoredBeat?.(index, beat),
              note: (event) => presenter.note?.(index, event),
              phrase: (event) => presenter.phrase?.(index, event),
            },
            compare,
          })
        : undefined,
    );
  }

  get state(): RoundState {
    return this.#state;
  }
  get paused(): boolean {
    return this.#paused;
  }
  /** Song time of the latest frame, as it's heard. */
  get ms(): number {
    return this.#ms;
  }
  get beat(): number {
    return this.#beat;
  }

  /** A player slot's scoring (none for an empty slot). */
  player(index: number): PlayerSession | undefined {
    return this.#sessions[index];
  }

  /** The mic's delay in ms right now (a phone's moves while singing; the presenter hears of it). */
  micDelay(index: number): number {
    return this.#livePitch.phoneDelay?.(index) ?? this.#delays[index] ?? 0;
  }

  /** The live pitch of a mic (by player slot) in song time. */
  timeline(index: number) {
    return this.#livePitch.timeline(index);
  }

  /** How long past a beat's end scoring waits for a player's frames. */
  streamTimeout(index: number): number {
    return this.#livePitch.timeout(index);
  }

  /** Phones start singing now, so they can open their mics before the round starts. */
  prepare() {
    if (this.#state === "disposed" || this.#stopSinging) return;
    this.#stopSinging = this.#options.singOnPhones?.(this.sources.phones) ?? (() => {});
  }

  /** Starts recording; `false` if the round was disposed meanwhile. Rejects if the mics fail. */
  async start(): Promise<boolean> {
    if (this.#state !== "idle") return this.#state === "running";
    this.#state = "starting";

    const microphones = this.sources.native.flatMap((player) => {
      const mic = this.players[player]?.microphone;
      return mic?.kind === "wired" ? [mic] : [];
    });
    // Only phones: nothing to record here.
    if (microphones.length > 0 && this.#options.record) {
      this.#lease = this.#options.record(microphones);
      try {
        const ready = await this.#unlessDisposed(this.#lease.ready);
        if (ready === DISPOSED) return false;
        if (!ready) throw new Error("Another recording took over before the round started");
      } catch (error) {
        // An obsolete screen must not abort the new round if its microphone start failed late.
        if (this.state === "disposed") return false;
        throw error;
      }
    }
    // Read through the getter: TypeScript doesn't know the await may have disposed the round.
    if (this.state === "disposed") return false;
    this.#state = "running";
    return true;
  }

  /** Whether frames move the round now. */
  #live() {
    return (this.#state === "running" || this.#state === "finishing") && !this.#paused;
  }

  /** Advances the clock, the live pitch and every player's scoring to `frame`. */
  tick(frame: PlaybackFrame) {
    if (!this.#live()) return;
    let songMs = frame.songMs;
    if (this.#ending) {
      // The media has ended, but with output latency its last moments are still on their way to the singers'
      // ears: the heard clock runs on in real time up to the end.
      const { endMs, perfMs, songMs: at } = this.#ending;
      songMs = Math.max(songMs, Math.min(endMs, at + (frame.perfMs - perfMs)));
    }
    const beat = msToBeat(this.song, songMs);
    this.#ms = songMs;
    this.#perfMs = frame.perfMs;
    this.#beat = beat;
    this.#livePitch.frame(frame.perfMs, songMs, true);
    for (const session of this.#sessions) session?.advance(songMs, beat);
    if (this.#options.legacyPitches) this.#compareTick(beat);
  }

  /** Stops the round where it is: frames are ignored until `resume`. Whether it paused just now. */
  pause(perfMs = performance.now()): boolean {
    if (!this.#live()) return false;
    this.#paused = true;
    // The live pitch stops placing frames until the song moves again.
    this.#livePitch.frame(perfMs, this.#ms, false);
    return true;
  }

  resume() {
    this.#paused = false;
    this.#pitchTick = undefined;
  }

  /** The scores and stats so far, as plain copies (for the round history); empty before it started. */
  result(): RoundResult {
    if (this.#state === "idle" || this.#state === "starting") return { scores: [], stats: [] };
    return {
      scores: this.players.map((_, index) => this.#sessions[index]?.score() ?? { normal: 0, golden: 0, bonus: 0 }),
      stats: this.players.map((_, index) => this.#sessions[index]?.stats() ?? createEmptyStats()),
    };
  }

  /**
   * Ends the round once the song is over. A beat is only scored once it has finished in each
   * mic's delayed time, so the last notes would be cut off: this waits out the longest delay plus
   * a beat (and the stream's lateness) while frames keep scoring, then scores what's left of every
   * player. Resolves with the final result, all scoring done; `undefined` if the round was
   * disposed in the meantime. Calling it again returns the same promise.
   */
  finish(options: { endMs?: number } = {}): Promise<RoundResult | undefined> {
    this.#finishing ??= this.#finish(options.endMs);
    return this.#finishing;
  }

  /**
   * `endMs`: where the media ended, in song time. The round's clock is the heard one, `outputLatency` behind the
   * media, so it stopped short of the end: the rest is still sung and scored.
   */
  async #finish(endMs: number | undefined): Promise<RoundResult | undefined> {
    if (this.#state === "disposed") return undefined;
    if (this.#state !== "running") return this.result();
    this.#state = "finishing";
    const unheardMs = endMs === undefined ? 0 : Math.max(0, endMs - this.#ms);
    if (unheardMs > 0) this.#ending = { endMs: endMs!, perfMs: this.#perfMs, songMs: this.#ms };

    const indices = [...this.players.keys()];
    // The stream's frames arrive a little after they were sung, so that's waited for too.
    const timeout = Math.max(0, ...indices.map((index) => this.streamTimeout(index)));
    const delay = Math.max(0, ...indices.map((index) => this.micDelay(index)));
    const tailMs = unheardMs + delay + beatToMsWithoutGap(this.song, 1) + timeout;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tail = await this.#unlessDisposed(
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, tailMs);
      }),
    );
    if (tail === DISPOSED) {
      clearTimeout(timer);
      return undefined;
    }

    const pitches = this.#options.legacyPitches
      ? await this.#unlessDisposed(this.#legacyPitches().catch(() => undefined))
      : undefined;
    if (pitches === DISPOSED || this.state === "disposed") return undefined;

    // Whatever the last frames said: the song is over at its end.
    if (this.#ending) {
      this.#ms = Math.max(this.#ms, this.#ending.endMs);
      this.#beat = msToBeat(this.song, this.#ms);
    }
    for (const session of this.#sessions) {
      if (!session) continue;
      session.advance(this.#ms, this.#beat, true);
      if (pitches) session.sampleLegacy(pitches[session.index] ?? null, this.#beat, true);
    }
    this.#state = "finished";
    return this.result();
  }

  /**
   * Lets go of everything: the live pitch, the phones and the recording (a newer round's
   * recording is left alone, see `recorder`). A pending `finish` settles with `undefined`, and
   * nothing is scored afterwards. Resolves once the recording is released.
   */
  async dispose(): Promise<void> {
    if (this.#state === "disposed") return;
    this.#state = "disposed";
    this.#resolveDisposal(DISPOSED);
    this.#livePitch.dispose();
    this.#stopSinging?.();
    for (const session of this.#sessions) session?.report();
    await this.#lease?.release();
  }

  #unlessDisposed<T>(promise: Promise<T>): Promise<T | typeof DISPOSED> {
    return Promise.race([promise, this.#disposal]);
  }

  #legacyPitches() {
    return this.#options.legacyPitches!({
      windowMs: beatToMsWithoutGap(this.song, 1),
      askedMs: this.#ms,
      sources: this.sources,
      delays: this.#delays,
    });
  }

  /**
   * Development comparison: each player scores a beat once it has finished in their mic's delayed
   * time, so a pitch is requested whenever one of those delayed beats ticks over. Summing the
   * floored beats changes whenever any of them does.
   */
  #compareTick(beat: number) {
    let tick = 0;
    for (const index of this.players.keys()) {
      tick += Math.floor(beat - msToBeatWithoutGap(this.song, this.micDelay(index)));
    }
    if (tick === this.#pitchTick) return;
    this.#pitchTick = tick;

    const request = ++this.#latestPitchRequest;
    this.#legacyPitches().then(
      (pitches) => {
        if (request < this.#appliedPitchRequest || !this.#live()) return;
        this.#appliedPitchRequest = request;
        for (const session of this.#sessions) session?.sampleLegacy(pitches[session.index] ?? null, this.#beat);
      },
      (error: unknown) => console.error("Failed to get pitches:", error),
    );
  }

  /**
   * Whether every note that ended by `ms` (song time) is scored for every player. A seek drops the frames still on
   * their way from the mics (they belong to the old position), so a skip waits for this: the last note before the
   * gap would lose its end, its bonus and its combo.
   */
  scoredUpTo(ms: number): boolean {
    return this.players.every((player, index) => {
      const scoring = this.#sessions[index];
      const voice = player ? this.song.voices[player.voice] : undefined;
      if (!scoring || !voice) return true;
      let lastBeat: number | undefined;
      for (const phrase of voice.phrases) {
        for (const note of phrase.notes) {
          const end = note.startBeat + note.length;
          if (beatToMs(this.song, end) <= ms && (lastBeat === undefined || end - 1 > lastBeat)) lastBeat = end - 1;
        }
      }
      return lastBeat === undefined || (scoring.scoredBeat() ?? -Infinity) >= lastBeat;
    });
  }

  /**
   * Where a skip jumps to (song time in seconds) from `currentMs`, the player's own clock: to 5
   * seconds before the next note when that's more than 5 seconds away and nobody is singing now.
   */
  skipTarget(currentMs: number): number | undefined {
    const voices = this.players.flatMap((player) => {
      const voice = player ? this.song.voices[player.voice] : undefined;
      return voice ? [voice] : [];
    });

    let nextNoteMs: number | null = null;
    for (const voice of voices) {
      for (const phrase of voice.phrases) {
        for (const note of phrase.notes) {
          if (note.type === "Freestyle") continue;
          const startMs = beatToMs(this.song, note.startBeat);
          const endMs = beatToMs(this.song, note.startBeat + note.length);
          // Someone is singing right now.
          if (currentMs >= startMs && currentMs < endMs) return undefined;
          if (startMs > currentMs && (nextNoteMs === null || startMs < nextNoteMs)) nextNoteMs = startMs;
        }
      }
    }

    if (nextNoteMs === null || nextNoteMs - currentMs <= 5000) return undefined;
    return Math.max(0, (nextNoteMs - 5000) / 1000);
  }
}
