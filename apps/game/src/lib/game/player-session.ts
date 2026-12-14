import type { PitchTimeline } from "~/lib/audio/pitch-timeline";
import { beatToMs, beatToMsWithoutGap, msToBeatWithoutGap } from "~/lib/ultrastar/bpm";
import type { Song } from "~/lib/ultrastar/song";
import type { Voice } from "~/lib/ultrastar/voice";
import type { PhraseRating } from "~/lib/utils/score";
import type { PlayerStats, Score } from "~/stores/round";

import { beatPitch } from "./beat-pitch";
import type { Difficulty } from "./pitch";
import type { NoteEvent, ProcessedBeat } from "./player-context";
import { beatsToProcess, isBeatCovered, isMeasuredBeat, lastFinishedBeat } from "./score-loop";
import { ScoringSession } from "./scoring";
import { createScoringComparison } from "./scoring-comparison";

export type PhraseRatingEvent = { id: number; rating: PhraseRating; bonus: boolean };

/** What a player's scoring publishes for drawing, as it happens. All optional. */
export interface PlayerSessionEvents {
  /** The score so far, after each change (a copy). */
  score?: (score: Score) => void;
  /** The last beat scored moved on (its processed beat, if sung, is in `processedBeat`). */
  scoredBeat?: (beat: number) => void;
  /** A (non-freestyle) note finished; carries the combo. */
  note?: (event: NoteEvent) => void;
  phrase?: (event: PhraseRatingEvent) => void;
}

export interface PlayerSessionOptions {
  index: number;
  song: Song;
  voice: Voice | undefined;
  difficulty: Difficulty;
  /** The player's live pitch, in song time. */
  timeline: () => PitchTimeline | undefined;
  /** How long past a beat's end scoring waits for the player's frames. */
  streamTimeout: () => number;
  /** The mic's delay in ms right now (a phone's can change while singing). */
  micDelay: () => number;
  events?: PlayerSessionEvents;
  /** Development: also scores the per-beat pitch requests, to compare (see `scoring-comparison`). */
  compare?: boolean;
}

export type PlayerSession = ReturnType<typeof createPlayerSession>;

/**
 * One player's part of a round: scores their voice beat by beat from the live pitch, and keeps
 * the totals as plain data, so a round's result never waits for the UI. Nothing here is reactive:
 * what the lanes draw (scored-beat watermark, combo and note events, phrase ratings, the score)
 * goes out through `events`, and the round's adapter turns it into Solid state.
 */
export function createPlayerSession(options: PlayerSessionOptions) {
  const { song, index, events } = options;
  const totals: Score = { normal: 0, golden: 0, bonus: 0 };
  const processedBeats = new Map<number, ProcessedBeat>();
  // One entry per beat that earned points, including a phrase bonus on that same beat.
  // Use the chart beat, not frame time: microphones can have different delays.
  const history: { beat: number; raw: number }[] = [];
  let combo = 0;
  let eventId = 0;

  const comparison = options.compare ? createScoringComparison(index) : undefined;

  const scoring = new ScoringSession(options.voice, options.difficulty, {
    score: (type, value) => {
      totals[type] += value;
      events?.score?.({ ...totals });
      comparison?.score("stream", value);
    },
    beat: (beat, processed) => processedBeats.set(beat, processed),
    note: (outcome) => {
      combo = outcome.combo;
      events?.note?.({ id: eventId++, ...outcome });
    },
    phrase: (rating, bonus) => events?.phrase?.({ id: eventId++, rating, bonus }),
  });

  /** `null` until scoring starts; beats can be negative, so no number works as "not started". */
  let lastScoredBeat: number | null = null;

  /** The song beat shifted back by the mic's delay: where this player's voice is. */
  const delayedBeat = (beat: number) => beat - msToBeatWithoutGap(song, options.micDelay());

  /**
   * Scores every beat that has finished in this mic's delayed time, each with the pitch stream's
   * frames from its end once they've arrived (`nowMs` is the song time). `ending`: the song is
   * over and its delay tail waited out, so everything up to the beat in progress counts, arrived
   * or not.
   */
  const advance = (nowMs: number, beat: number, ending = false) => {
    const target = ending ? Math.floor(beat) : lastFinishedBeat(delayedBeat(beat));
    // Start at the current beat instead of back-filling from the song start (e.g. a player
    // joining mid-song). Nothing is scored twice after a seek back.
    const from = lastScoredBeat ?? target - 1;
    if (target <= from) return;
    const previous = lastScoredBeat;
    lastScoredBeat = from;

    const timeline = options.timeline();
    const latest = timeline?.latest()?.time;
    const delay = options.micDelay();
    const beatMs = beatToMsWithoutGap(song, 1);
    const timeout = options.streamTimeout();
    for (let next = from + 1; next <= target; next++) {
      const endMs = beatToMs(song, next + 1) + delay;
      if (!ending && !isBeatCovered(endMs, latest, nowMs, timeout)) break;
      // Scored first: `comparison?.beat(…)` wouldn't evaluate its arguments without a comparison.
      const correct = scoring.scoreBeat(next, beatPitch(timeline, endMs, beatMs));
      const raw = totals.normal + totals.golden + totals.bonus;
      if (raw !== (history.at(-1)?.raw ?? 0)) history.push({ beat: next, raw });
      comparison?.beat("stream", next, correct);
      lastScoredBeat = next;
    }
    if (lastScoredBeat !== previous) events?.scoredBeat?.(lastScoredBeat);
  };

  // Development: the per-beat pitch requests scoring used before, on the side.
  const legacy = comparison
    ? new ScoringSession(options.voice, options.difficulty, {
        score: (_type, value) => comparison.score("legacy", value),
        beat: () => {},
        note: () => {},
        phrase: () => {},
      })
    : undefined;
  let lastLegacyBeat: number | null = null;
  /** A per-beat pitch sample (Hz, or -1/null for none) taken at song `beat`. */
  const sampleLegacy = (pitch: number | null, beat: number, ending = false) => {
    if (!legacy || !comparison) return;
    const lastFinished = ending ? Math.floor(beat) : lastFinishedBeat(delayedBeat(beat));
    const from = lastLegacyBeat ?? lastFinished - 1;
    if (lastFinished <= from) return;
    for (const next of beatsToProcess(from, lastFinished)) {
      const hz = ending || isMeasuredBeat(next, lastFinished) ? (pitch ?? -1) : -1;
      comparison.beat("legacy", next, legacy.scoreBeat(next, hz));
    }
    lastLegacyBeat = lastFinished;
  };

  return {
    index,
    advance,
    sampleLegacy,
    /** The score so far, a copy. */
    score: (): Score => ({ ...totals }),
    scoreHistory: () => history.slice(),
    stats: (): PlayerStats => scoring.stats(),
    /** A beat sung with some pitch, once scored. */
    processedBeat: (beat: number) => processedBeats.get(beat),
    /** The last beat scored, `null` before the first. */
    scoredBeat: () => lastScoredBeat,
    combo: () => combo,
    report: () => comparison?.report(),
  };
}
