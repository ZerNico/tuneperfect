import { afterEach, describe, expect, it, vi } from "vitest";

import type { PlayerSelection, RoundSongResult } from "~/stores/round";
import { createTestRound, singsVoice, totalOf } from "~/test/round";
import { golden, note, song, songEndMs, voice } from "~/test/songs";

import { calculatePlayerResults } from "./round-totals";
import { scoreRace } from "./score-race";

// Both singers miss the last note, leaving fractional per-song totals.
const track = song({ gap: 1000, voices: [voice([note(0, 4)], [golden(40, 4)], [note(60, 1)])] });

async function play(): Promise<RoundSongResult> {
  vi.useFakeTimers();
  const melody = singsVoice(track);
  const round = createTestRound({
    song: track,
    singers: [
      { sings: (ms) => (ms < 5000 ? melody(ms) : null) },
      undefined,
      { sings: (ms) => (ms >= 5000 && ms < 14000 ? melody(ms) : null), delay: 150 },
    ],
  });
  await round.start();
  round.play(songEndMs(track));
  const result = await round.finish();
  const players = round.session.players as PlayerSelection[];
  const history = players.map((_, slot) => round.session.player(slot)?.scoreHistory() ?? []);
  return { ...result!, song: { song: track, mode: "single", length: "full", players }, history };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("results race", () => {
  it("replays a real overtake, keeping mic delays, empty slots and the instrumental out of the race", async () => {
    const result = await play();
    const totals = calculatePlayerResults([result]).map((p) => p.total);
    const race = scoreRace([result], totals);
    expect(race.slots).toEqual([0, 2]);
    expect(race.scoreAt(0, 0)).toBe(0);
    // The hand-off eases across the midpoint instead of stopping and starting on one frame.
    expect(race.scoreAt(1, 0.44)).toBe(0);
    expect(race.scoreAt(0, 0.5)).toBeGreaterThan(race.scoreAt(1, 0.5));
    expect(race.scoreAt(0, 0.56)).toBe(totals[0]);
    expect(race.scoreAt(1, 0.9)).toBeGreaterThan(race.scoreAt(0, 0.9));
    expect(result.history![2]!.at(-1)).toEqual({ beat: 43, raw: totalOf(result.scores[2]) });
    expect(totals.map((_, i) => race.scoreAt(i, 1))).toEqual(totals);
  });

  it("carries unrounded totals through a medley and never goes backwards", async () => {
    const first = await play();
    const songs = [first, first, first];
    const totals = calculatePlayerResults(songs).map((p) => p.total);
    const race = scoreRace(songs, totals);
    // The first player is resting after their first phrase, before the next song comes in.
    expect(race.scoreAt(0, 0.25)).toBeCloseTo((44 * 100000) / 139);
    for (const [index, total] of totals.entries()) {
      let previous = 0;
      for (let frame = 0; frame <= 100; frame++) {
        const score = race.scoreAt(index, race.progress(frame / 100));
        expect(score).toBeGreaterThanOrEqual(previous);
        previous = score;
      }
      expect(previous).toBe(total);
    }
  });

  it("smooths phrase bonuses at 60 Hz without splitting a tie or needing a catch-up frame", async () => {
    const result = await play();
    const notes = Array.from({ length: 20 }, (_, i) => [note(i * 50, 50)]);
    result.song.song = song({ voices: [voice(...notes)] });
    const hits = Array.from({ length: 1000 }, (_, beat) => ({
      beat,
      raw: (beat + 1) * 10 + Math.floor((beat + 1) / 50) * 50,
    }));
    result.history = [hits, [], hits];
    const perfect = { normal: 10000, golden: 0, bonus: 1000 };
    result.scores = [perfect, result.scores[1]!, perfect];
    const race = scoreRace([result], [100000, 100000]);
    let previous = 0;
    let speed = 0;
    const frames = (race.duration * 60) / 1000;
    for (let frame = 1; frame <= frames; frame++) {
      const progress = race.progress(frame / frames);
      const score = race.scoreAt(0, progress);
      expect(score).toBe(race.scoreAt(1, progress));
      // A bonus used to add ~450 points to one frame and disappear from the next.
      const step = score - previous;
      expect(Math.abs(step - speed)).toBeLessThan(75);
      speed = step;
      previous = score;
    }
    expect(previous).toBe(100000);
  });

  it("slows close finishes, treats ties equally and skips a silent round", () => {
    const close = scoreRace([], [99500, 100000]);
    const clear = scoreRace([], [100000, 70000]);
    expect(close.duration).toBeGreaterThan(clear.duration);
    expect(close.progress(0.75)).toBeGreaterThan(clear.progress(0.75));
    expect(scoreRace([], [100, 100]).duration).toBe(close.duration);
    expect(scoreRace([], [0, 0]).duration).toBe(0);
  });
});
