/** Phone samples belong to the time they were sung. A pause must neither discard an in-flight
 * beat nor turn singing in the menu into points. We control frame delivery, not mic detection. */
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import * as fc from "fast-check";
import { vi } from "vitest";

import { createLivePitch } from "~/lib/game/live-pitch";
import { RoundSession } from "~/lib/game/round-session";
import type { PhoneFrameListener } from "~/lib/phone-mic";
import { apiUser } from "~/test/players";
import { note, song, voice } from "~/test/songs";

// Only the two external streams are replaced. Clock, gate, timeline and scoring are real.
const phone = vi.hoisted(() => ({ delay: 0, send: undefined as PhoneFrameListener | undefined }));
vi.mock("~/lib/audio/pitch-stream", () => ({ subscribePitchStream: () => () => {} }));
vi.mock("~/lib/phone-mic", () => ({
  phoneMics: {
    delay: () => phone.delay,
    subscribe: (_id: string, send: PhoneFrameListener) => {
      phone.send = send;
      return () => {
        phone.send = undefined;
      };
    },
  },
}));

const histories = fc.record({
  delay: fc.integer({ min: 0, max: 200 }),
  pauseMs: fc.integer({ min: 20, max: 500 }),
  beats: fc.array(fc.constantFrom("on time", "during pause", "after resume", "timeout", "silent"), {
    minLength: 1,
    maxLength: 6,
  }),
});
type History = typeof histories extends fc.Arbitrary<infer H> ? H : never;

// Each isolated one-beat phrase is either a hit (10 + 1 bonus) or a miss. Coverage is owed
// on delivery or at the phone's deadline, never just because the playback clock got there.
function model({ beats }: History) {
  let hits = 0;
  return beats.map((delivery, i) => {
    if (delivery !== "silent" && delivery !== "timeout") hits++;
    return { early: false, covered: true, normal: hits * 10, bonus: hits, phrases: i + 1 };
  });
}

async function run({ delay, pauseMs, beats }: History) {
  phone.delay = delay;
  // 250 ms beats, 1500 ms between notes. Even the full 1000 ms timeout fits in the rest.
  const chart = voice(...beats.map((_, i) => [note(i * 6, 1, 69)]));
  const round = new RoundSession({
    song: song({ bpm: 60, voices: [chart] }),
    difficulty: "hard",
    players: [
      { player: apiUser("phone"), voice: 0, microphone: { kind: "phone", color: "sky" }, phone: { userId: "phone" } },
    ],
    livePitch: ({ sources }) => createLivePitch(sources),
  });
  let paused = 0;
  const tick = (ms: number) => round.tick({ perfMs: ms + paused, songMs: ms });
  try {
    await round.start();
    tick(0);
    return beats.map((delivery, i) => {
      const end = 1500 * i + 250;
      const at = end + delay;
      const capture = at + paused;
      const send = () => phone.send!(capture - 10, delivery === "silent" ? -1 : 440, 0.5, at + paused);
      tick(at);
      if (delivery === "timeout") tick(at + 999);
      const early = round.scoredUpTo(end);
      let covered: boolean;
      if (delivery === "timeout") {
        tick(at + 1000);
        covered = round.scoredUpTo(end);
        phone.send!(capture, 440, 0.5, capture + 1001);
        tick(at + 1001);
      } else {
        if (delivery !== "on time") {
          round.pause(capture);
          paused += pauseMs;
          if (delivery === "during pause") send();
          phone.send!(capture + 5, 440, 0.5, capture + pauseMs);
          round.resume();
          tick(at);
        }
        if (delivery !== "during pause") send();
        // A silent frame covers the end without supplying any pitch. A stale voiced frame
        // that arrives after it must not change the result, even for a silent singer.
        phone.send!(at + paused + 1, -1, 0, at + paused + 1);
        phone.send!(capture - 20, 440, 0.5, at + paused + 2);
        tick(at + 2);
        covered = round.scoredUpTo(end);
      }
      const player = round.player(0)!;
      const { normal, bonus } = player.score();
      return { early, covered, normal, bonus, phrases: player.stats().phrasesTotal };
    });
  } finally {
    await round.dispose();
  }
}

const resume: History = { delay: 100, pauseMs: 100, beats: ["after resume", "silent"] };
oracleProperty<History, ReturnType<typeof model>>({
  id: "live-pitch-timing",
  owns: [
    "apps/game/src/lib/game/round-session.ts",
    "apps/game/src/lib/game/scrolling/song-clock.ts",
    "apps/game/src/lib/game/live-pitch.ts#createLivePitch",
    "apps/game/src/lib/game/player-session.ts#createPlayerSession",
  ],
  law: {
    statement:
      "Score delivered beats at capture time, ignoring paused and out-of-order frames. Only the phone deadline may force an uncovered beat silent.",
    authority:
      "SongClock's pause contract, PitchTimeline's ordered-stream rule and the phone deadline in score-loop.test.ts.",
    limits:
      "One phone with a stable delay, one-beat phrases, no seek, clock drift, packet decoding or hardware. Frame times are already on the host clock.",
  },
  histories: {
    arbitrary: histories,
    runs: 60,
    fixedSeeds: [142],
    states: ["during pause", "after resume", "timeout", "silent"],
    constructed: [
      {
        name: "pause and deadline",
        enters: ["during pause", "after resume", "timeout", "silent"],
        build: (base) => ({
          ...base,
          beats: ["during pause", "after resume", "timeout", "silent", ...base.beats.slice(0, 2)],
        }),
      },
    ],
    fixed: [{ name: "quick resume", history: resume }],
  },
  reached: ({ beats }) => beats.filter((delivery) => delivery !== "on time"),
  model,
  async driver(history, observe) {
    observe("beat results", await run(history));
  },
  check: (_, trace, expected) => differs("beat results", "timing", trace[0]?.value, expected) ?? pass,
  calibrations: [
    {
      name: "misses a pre-pause beat",
      law: "timing",
      history: { fixed: "quick resume" },
      corrupt: (trace) =>
        trace.map(({ checkpoint, value }) => {
          const beats = structuredClone(value as ReturnType<typeof model>);
          beats[0]!.normal = 0;
          return { checkpoint, value: beats };
        }),
    },
  ],
});
