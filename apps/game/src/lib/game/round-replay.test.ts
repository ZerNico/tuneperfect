import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getMaxScore, getRoundTotalScore, MAX_POSSIBLE_SCORE } from "~/lib/utils/score";
import { createTestRound, silent, singsVoice, type TestSinger, totalOf } from "~/test/round";
import { duetSong, golden, note, practiceSong, song, songEndMs, voice } from "~/test/songs";

/** Whole rounds through the real scoring, sung by scripted singers. */

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/** Plays a song from start to end with `singers` and returns the final result. */
async function replay(
  options: Parameters<typeof createTestRound>[0],
  play: (round: ReturnType<typeof createTestRound>, endMs: number) => void = (round, endMs) => round.play(endMs),
) {
  const round = createTestRound(options);
  await round.start();
  play(round, songEndMs(options.song));
  const result = await round.finish();
  if (!result) throw new Error("The round was disposed");
  return result;
}

const practiceVoice = practiceSong.voices[0]!;
const maxPractice = getMaxScore(practiceVoice);
/** Notes that count for stats: everything but freestyle. */
const scoredNotes = practiceVoice.phrases.flatMap((p) => p.notes).filter((n) => n.type !== "Freestyle");

const perfect: TestSinger = { sings: singsVoice(practiceSong) };

describe("round replay", () => {
  it("gives a perfect singer every point, every note and every phrase", async () => {
    const result = await replay({ song: practiceSong, singers: [perfect] });

    expect(result.scores[0]).toEqual(maxPractice);
    expect(getRoundTotalScore(result.scores[0]!, practiceVoice)).toBe(MAX_POSSIBLE_SCORE);
    expect(result.stats[0]).toEqual({
      maxCombo: scoredNotes.length,
      notesHit: scoredNotes.length,
      notesTotal: scoredNotes.length,
      goldenNotesHit: 1,
      goldenNotesTotal: 1,
      perfectPhrases: 3,
      phrasesTotal: 3,
    });
  });

  it("gives a silent singer nothing but still finishes the round", async () => {
    const result = await replay({ song: practiceSong, singers: [{ sings: silent }] });

    expect(result.scores[0]).toEqual({ normal: 0, golden: 0, bonus: 0 });
    expect(result.stats[0]).toMatchObject({
      notesHit: 0,
      notesTotal: scoredNotes.length,
      maxCombo: 0,
      perfectPhrases: 0,
    });
    expect(result.stats[0]?.phrasesTotal).toBe(3);
  });

  it("scores a singer an octave off like one in tune", async () => {
    const up = await replay({ song: practiceSong, singers: [{ sings: singsVoice(practiceSong, 0, { shift: 12 }) }] });
    const down = await replay({
      song: practiceSong,
      singers: [{ sings: singsVoice(practiceSong, 0, { shift: -12 }) }],
    });

    expect(up.scores[0]).toEqual(maxPractice);
    expect(down.scores[0]).toEqual(maxPractice);
  });

  it("only needs a voice on rap notes, never scores freestyle, and doubles golden notes", async () => {
    // In tune nowhere except the rap note, which only needs a voice.
    const rapOnly = await replay({
      song: practiceSong,
      singers: [{ sings: (ms) => (ms >= 5000 && ms < 6000 ? 40 : null) }],
    });
    expect(rapOnly.scores[0]).toEqual({ normal: 4 * 10, golden: 0, bonus: 0 });

    // Golden beats are worth 20, normal (and rap) ones 10; the bonus is a point per beat of a phrase over 90 %.
    expect(maxPractice).toEqual({
      normal: (4 + 4 + 2 + 4 + 4 + 3) * 10,
      golden: 6 * 20,
      bonus: 4 + 4 + 2 + 4 + 4 + 3 + 6,
    });
  });

  it("rates each phrase once and pays its bonus only above 90 %", async () => {
    // One wrong beat out of 10 in the first phrase (90 %): rated great, no bonus. The others stay perfect.
    const result = await replay({
      song: practiceSong,
      // Beat 5 is forgiven by the joker (a wrong beat right after a right one), beat 6 isn't.
      singers: [{ sings: singsVoice(practiceSong, 0, { wrong: (beat) => beat === 5 || beat === 6 }) }],
    });

    expect(result.stats[0]).toMatchObject({ phrasesTotal: 3, perfectPhrases: 2 });
    expect(result.scores[0]?.bonus).toBe(maxPractice.bonus - 10);
    expect(result.scores[0]?.normal).toBe(maxPractice.normal - 10);
  });

  it("forgives one wrong beat after a right one (the joker)", async () => {
    const result = await replay({
      song: practiceSong,
      singers: [{ sings: singsVoice(practiceSong, 0, { wrong: (beat) => beat === 5 || beat === 31 }) }],
    });
    expect(result.scores[0]).toEqual(maxPractice);
  });

  it.each([30, 60, 120, 144, 240])("scores the same at %i frames a second", async (fps) => {
    const singing = singsVoice(practiceSong, 0, { wrong: (beat) => beat % 5 === 1 || beat % 5 === 2 });
    const reference = await replay({ song: practiceSong, singers: [{ sings: singing }] });
    const result = await replay({ song: practiceSong, singers: [{ sings: singing }] }, (round, end) =>
      round.play(end, 1000 / fps),
    );

    expect(totalOf(reference.scores[0])).toBeLessThan(totalOf(maxPractice));
    expect(result).toEqual(reference);
  });

  it("scores the same with irregular frames and a long stall", async () => {
    const singing = singsVoice(practiceSong, 0, { wrong: (beat) => beat % 4 === 1 || beat % 4 === 2 });
    const reference = await replay({ song: practiceSong, singers: [{ sings: singing }] });
    const jittery = await replay({ song: practiceSong, singers: [{ sings: singing }] }, (round, end) =>
      round.play(end, [16, 16, 32, 16, 80, 16, 120, 16]),
    );
    const stalled = await replay({ song: practiceSong, singers: [{ sings: singing }] }, (round, end) => {
      round.play(4000);
      // The window was hidden: one frame two seconds later. The audio and the mic went on meanwhile.
      round.play(6000, 2000);
      round.play(end);
    });

    expect(totalOf(reference.scores[0])).toBeLessThan(totalOf(maxPractice));
    expect(jittery).toEqual(reference);
    expect(stalled).toEqual(reference);
  });

  it("scores a delayed mic like one without delay", async () => {
    const result = await replay({ song: practiceSong, singers: [{ ...perfect, delay: 180 }] });
    expect(result.scores[0]).toEqual(maxPractice);
  });

  it("waits for late frames within the stream timeout, and scores frames later than that as silence", async () => {
    const onTime = await replay({ song: practiceSong, singers: [{ ...perfect, lateMs: 150 }] });
    expect(onTime.scores[0]).toEqual(maxPractice);

    const tooLate = await replay({ song: practiceSong, singers: [{ ...perfect, lateMs: 600 }] });
    expect(totalOf(tooLate.scores[0])).toBeLessThan(totalOf(maxPractice) / 2);
  });

  it("gives a phone singer its own delay and a longer wait for frames over WiFi", async () => {
    // A phone's frames may be held back for a while: 600 ms late is still in time for it.
    const result = await replay({ song: practiceSong, singers: [{ ...perfect, mic: "phone", lateMs: 600 }] });
    expect(result.scores[0]).toEqual(maxPractice);
  });

  it("scores the same after a pause, without scoring anything twice", async () => {
    const singing = singsVoice(practiceSong, 0, { wrong: (beat) => beat === 22 || beat === 23 });
    const reference = await replay({ song: practiceSong, singers: [{ sings: singing }] });
    const paused = await replay({ song: practiceSong, singers: [{ sings: singing }] }, (round, end) => {
      round.play(4500);
      expect(round.pause()).toBe(true);
      // Frames while paused move nothing (the song's clock stands still).
      round.session.tick({ perfMs: 9000, songMs: 9000 });
      expect(round.session.ms).toBe(4500);
      round.resume();
      round.play(end);
    });

    expect(totalOf(reference.scores[0])).toBeLessThan(totalOf(maxPractice));
    expect(paused).toEqual(reference);
  });

  it("keeps scoring right after a skip over an instrumental", async () => {
    const long = song({
      gap: 0,
      voices: [voice([note(0, 4, 60)], [note(80, 4, 62), golden(84, 4, 64)])],
    });
    const result = await replay({ song: long, singers: [{ sings: singsVoice(long) }] }, (round, end) => {
      round.play(1500);
      // The skip lands 5 s before the next note.
      round.seek(15_000);
      round.play(end);
    });

    expect(result.scores[0]).toEqual(getMaxScore(long.voices[0]!));
  });

  it("scores the song's last moments with output latency (they're heard after the media ends)", async () => {
    // The practice song ends right after a golden note: with 500 ms of latency the media ends while it's still
    // being heard, and sung.
    const result = await replay({ song: practiceSong, singers: [perfect], outputLatencyMs: 500 });
    expect(result.scores[0]).toEqual(maxPractice);
    expect(result.stats[0]).toMatchObject({ goldenNotesHit: 1, perfectPhrases: 3 });
  });

  it("only skips once the note before the gap is scored", async () => {
    // A golden note ending at 1 s, then nothing until 20 s. The mic is 300 ms late.
    const gapped = song({ bpm: 120, voices: [voice([golden(0, 8, 64)], [note(160, 8, 62)])] });
    const round = createTestRound({ song: gapped, singers: [{ sings: singsVoice(gapped), delay: 300 }] });
    await round.start();
    round.play(1000);
    // Its last beats still wait for the mic's frames: skipping now would drop them.
    expect(round.session.skipTarget(1000)).toBe(15);
    expect(round.session.scoredUpTo(round.session.ms)).toBe(false);

    let waitedMs = 0;
    while (!round.session.scoredUpTo(round.session.ms)) {
      round.play(round.clock + 10);
      waitedMs += 10;
    }
    // The mic delay, a beat (125 ms) and the stream timeout at most.
    expect(waitedMs).toBeLessThanOrEqual(300 + 125 + 200);
    round.seek(15_000);
    round.play(songEndMs(gapped));
    const result = await round.finish();

    expect(result?.scores[0]).toEqual(getMaxScore(gapped.voices[0]!));
  });

  it("has no rounding drift with a fractional tempo and gap", async () => {
    const odd = song({
      bpm: 87.53,
      gap: 1234.5,
      voices: [voice([note(0, 3, 60), note(3, 5, 65), note(9, 2, 67)], [note(14, 7, 64), golden(23, 9, 62)])],
    });
    const result = await replay({ song: odd, singers: [{ sings: singsVoice(odd), delay: 77 }] }, (round, end) =>
      round.play(end, [13, 17, 21]),
    );

    expect(result.scores[0]).toEqual(getMaxScore(odd.voices[0]!));
  });

  it("scores four singers independently, each against their own voice", async () => {
    const result = await replay({
      song: duetSong,
      singers: [
        { sings: singsVoice(duetSong, 0), voice: 0 },
        { sings: singsVoice(duetSong, 1), voice: 1 },
        // Singing the other voice: mostly wrong.
        { sings: singsVoice(duetSong, 0), voice: 1, delay: 120 },
        { sings: silent, voice: 0, mic: "phone" },
      ],
    });

    expect(result.scores[0]).toEqual(getMaxScore(duetSong.voices[0]!));
    expect(result.scores[1]).toEqual(getMaxScore(duetSong.voices[1]!));
    expect(totalOf(result.scores[2])).toBe(0);
    expect(totalOf(result.scores[3])).toBe(0);
  });

  it("keeps each player in their slot around empty ones", async () => {
    const result = await replay({ song: practiceSong, singers: [undefined, perfect, undefined, { sings: silent }] });

    expect(result.scores).toHaveLength(4);
    expect(totalOf(result.scores[0])).toBe(0);
    expect(result.scores[1]).toEqual(maxPractice);
    expect(totalOf(result.scores[2])).toBe(0);
    expect(totalOf(result.scores[3])).toBe(0);
    expect(result.stats[0]?.notesTotal).toBe(0);
  });

  it("keeps a reference result for a typical imperfect singer", async () => {
    // Changes to scoring show up here as a changed result: check they're meant, then update it.
    const result = await replay({
      song: practiceSong,
      // Pairs of wrong beats: the joker only forgives the first of each.
      singers: [
        { sings: singsVoice(practiceSong, 0, { wrong: (beat) => beat % 6 === 2 || beat % 6 === 3 }), delay: 90 },
      ],
      difficulty: "medium",
    });
    expect(result).toMatchInlineSnapshot(`
      {
        "scores": [
          {
            "bonus": 8,
            "golden": 100,
            "normal": 200,
          },
        ],
        "stats": [
          {
            "goldenNotesHit": 1,
            "goldenNotesTotal": 1,
            "maxCombo": 7,
            "notesHit": 7,
            "notesTotal": 7,
            "perfectPhrases": 1,
            "phrasesTotal": 3,
          },
        ],
      }
    `);
  });
});
