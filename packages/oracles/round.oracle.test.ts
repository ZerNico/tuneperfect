/** Only a live round with its own recorder may start or report a start failure. At the other
 * end of playback a pending finish yields one final result or cancellation, never both.
 * These are controlled leases and song-time samples, not Electron devices or media events. */
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { vi } from "vitest";

import { PitchTimeline } from "~/lib/audio/pitch-timeline";
import { RoundSession } from "~/lib/game/round-session";
import { guest, selection } from "~/test/players";
import { note, song, voice } from "~/test/songs";

// One 250 ms note. Count releases at the boundaries the session owns.
function setup(ready: Promise<boolean>, delay = 0) {
  const timeline = new PitchTimeline();
  const released = { recorder: 0, stream: 0, phones: 0 };
  const player = selection(guest);
  if (player.microphone.kind === "wired") player.microphone.delay = delay;
  const round = new RoundSession({
    song: song({ bpm: 60, voices: [voice([note(0, 1, 69)])] }),
    players: [player],
    difficulty: "hard",
    record: () => ({
      ready,
      release: async () => {
        released.recorder++;
      },
    }),
    singOnPhones: () => () => {
      released.phones++;
    },
    livePitch: () => ({
      timeline: () => timeline,
      timeout: () => 200,
      frame: () => {},
      dispose: () => {
        released.stream++;
      },
    }),
  });
  round.prepare();
  round.prepare();
  return { round, timeline, released };
}

const starts = ["ready", "superseded", "error"] as const;
oracleProperty({
  id: "round-start",
  owns: ["apps/game/src/lib/game/round-session.ts"],
  law: {
    statement:
      "Starting requires a live recorder lease. Only a still-active start may expose a microphone error. Disposal releases each resource once.",
    authority:
      "RecordingLease.ready in recorder.ts and RoundSession.start's cancellation contract. The screen aborts the round on a rejected start.",
    limits: "One wired player, one pending lease. No native device behavior or routing.",
  },
  histories: starts.flatMap((outcome) => ["active", "left", "leaving"].map((screen) => ({ outcome, screen }))),
  label: ({ outcome, screen }) => `${outcome}: ${screen}`,
  model: ({ outcome, screen }) => ({
    result: screen !== "active" ? false : outcome === "ready" ? true : "rejected",
    running: screen === "active" && outcome === "ready",
    released: { recorder: 1, stream: 1, phones: 1 },
  }),
  async driver({ outcome, screen }, observe) {
    const ready = Promise.withResolvers<boolean>();
    const { round, released } = setup(ready.promise);
    try {
      const start = round.start().catch(() => "rejected");
      if (screen === "left") await round.dispose();
      if (outcome === "error") ready.reject(new Error("no device"));
      else ready.resolve(outcome === "ready");
      // The recorder settled, but the awaiting screen hasn't resumed yet.
      if (screen === "leaving") await round.dispose();
      const result = await start;
      const running = round.state === "running";
      await round.dispose();
      await round.dispose();
      observe("start settled", { result, running, released });
    } finally {
      await round.dispose();
    }
  },
  check: (_, trace, expected) => differs("start settled", "lease", trace[0]?.value, expected) ?? pass,
  calibrations: [
    {
      name: "reports an obsolete microphone failure",
      law: "lease",
      history: { enumerated: 7 },
      corrupt: (trace) =>
        trace.map(({ checkpoint, value }) => ({ checkpoint, value: { ...(value as object), result: "rejected" } })),
    },
  ],
});

// The media stops 125 ms ahead of what the singer hears. The final sample arrives just
// before the stream timeout. Only the finish timer can perform the final scoring pass.
const tails = [0, 180].flatMap((delay) => ["hit", "silence", "cancel"].map((outcome) => ({ delay, outcome })));
oracleProperty({
  id: "round-finish",
  owns: ["apps/game/src/lib/game/round-session.ts"],
  law: {
    statement:
      "Finish waits for output latency, mic delay, a beat and stream timeout. Concurrent finishes share a result. Disposal cancels it and freezes scoring.",
    authority:
      "The finish and dispose contracts in round-session.ts and the output latency cases in round-replay.test.ts.",
    limits:
      "One beat, 125 ms of output latency, fixed mic delay, no extra render frames during the tail or legacy pitch comparison.",
  },
  histories: tails,
  label: ({ delay, outcome }) => `${outcome} at ${delay} ms`,
  model: ({ outcome }) => ({
    same: true,
    before: "finishing",
    after: outcome === "cancel" ? "disposed" : "finished",
    final: outcome === "cancel" ? null : outcome === "hit" ? 11 : 0,
    frozen: outcome === "hit" ? 10 : 0,
    phrases: outcome === "cancel" ? 0 : 1,
  }),
  async driver({ delay, outcome }, observe) {
    const { round, timeline } = setup(Promise.resolve(true), delay);
    vi.useFakeTimers();
    try {
      await round.start();
      round.tick({ perfMs: 0, songMs: 0 });
      round.tick({ perfMs: 125, songMs: 125 });
      const pending = round.finish({ endMs: 250 });
      const same = pending === round.finish();
      await vi.advanceTimersByTimeAsync(125 + delay + 199);
      if (outcome !== "silence") timeline.push(250 + delay, 440, 0.5);
      await vi.advanceTimersByTimeAsync(250);
      const before = round.state;
      if (outcome === "cancel") await round.dispose();
      await vi.advanceTimersByTimeAsync(outcome === "cancel" ? 0 : 1);
      // Cancellation must settle without running the remaining timer.
      const final = await Promise.race([pending, Promise.resolve("pending" as const)]);
      const score = final === "pending" ? undefined : final?.scores[0];
      round.tick({ perfMs: 5000, songMs: 5000 });
      const player = round.player(0)!;
      observe("tail", {
        same,
        before,
        after: round.state,
        final: score ? score.normal + score.bonus : (final ?? null),
        frozen: player.score().normal,
        phrases: player.stats().phrasesTotal,
      });
    } finally {
      vi.useRealTimers();
      await round.dispose();
    }
  },
  check: (_, trace, expected) => differs("tail", "finish", trace[0]?.value, expected) ?? pass,
  calibrations: [
    {
      name: "drops the last bonus",
      law: "finish",
      history: { enumerated: 3 },
      corrupt: (trace) =>
        trace.map(({ checkpoint, value }) => ({ checkpoint, value: { ...(value as object), final: 10 } })),
    },
  ],
});
