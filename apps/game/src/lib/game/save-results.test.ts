import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Highscore } from "~/components/highscore-list";
import type { User } from "~/lib/types";
import { apiUser, guest, localUser } from "~/test/players";

import type { PlayerResult } from "./round-totals";
import {
  createResultSaver,
  type FinishedRound,
  type OnlineScore,
  PREVIOUS_SCORES_TIMEOUT_MS,
  type ResultStorage,
  UPLOAD_TIMEOUT_MS,
} from "./save-results";

const result = (player: User, total: number): PlayerResult => ({
  player,
  micColor: "sky",
  total,
  tier: "a",
  stats: {
    maxCombo: 0,
    notesHit: 0,
    notesTotal: 0,
    goldenNotesHit: 0,
    goldenNotesTotal: 0,
    perfectPhrases: 0,
    phrasesTotal: 0,
  },
});

/** Storage that records what happens, in order; the online parts answer however a test says. */
function fakeStorage(options: { localScores?: Highscore[] } = {}) {
  const log: string[] = [];
  const uploads: { token: string; score: OnlineScore; signal: AbortSignal }[] = [];
  const best: Highscore[][] = [];
  let previous: () => Promise<readonly Highscore[] | null> = () => Promise.resolve(null);
  let upload: (score: OnlineScore, signal: AbortSignal) => Promise<unknown> = () => Promise.resolve();

  const storage: ResultStorage = {
    markSongPlayed: (hash) => log.push(`played ${hash}`),
    localScores: () => options.localScores ?? [],
    addLocalScore: (playerId, hash, difficulty, score) => log.push(`local ${playerId} ${hash} ${difficulty} ${score}`),
    previousOnlineScores: () => {
      log.push("previous");
      return previous();
    },
    upload: (token, score, signal) => {
      uploads.push({ token, score, signal });
      log.push(`upload ${score.userId} ${score.score}`);
      return upload(score, signal);
    },
    uploaded: () => log.push("uploaded"),
    rememberBest: (scores) => {
      best.push([...scores]);
      log.push(`best ${scores.map((s) => `${s.user.id}:${s.score}`).join(",")}`);
    },
  };
  return {
    storage,
    log,
    uploads,
    best,
    previousAnswers: (fn: typeof previous) => (previous = fn),
    uploadsAnswer: (fn: typeof upload) => (upload = fn),
  };
}

const round = (overrides: Partial<FinishedRound> = {}): FinishedRound => ({
  songHashes: ["song"],
  highscore: { hash: "song", difficulty: "hard" },
  players: [result(localUser("l1"), 80_000), result(apiUser("a1"), 70_000), result(guest, 90_000)],
  lobbyToken: "lobby-token",
  ...overrides,
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("createResultSaver", () => {
  it("saves local scores right away, without waiting for the network", () => {
    const { storage, log, previousAnswers } = fakeStorage();
    // The online scores from before never come.
    previousAnswers(() => new Promise(() => {}));

    void createResultSaver(storage)(round());

    expect(log).toEqual(["played song", "best ", "local l1 song hard 80000", "previous"]);
  });

  it("remembers the local bests from before saving this round's scores", () => {
    const { storage, log } = fakeStorage({ localScores: [{ user: localUser("l1"), score: 85_000 }] });
    void createResultSaver(storage)(round({ lobbyToken: undefined }));
    expect(log.indexOf("best l1:85000")).toBeLessThan(log.indexOf("local l1 song hard 80000"));
  });

  it("saves once, however often it's committed", async () => {
    const { storage, log } = fakeStorage();
    const save = createResultSaver(storage);
    await save(round());
    await save(round());
    expect(log.filter((entry) => entry.startsWith("local"))).toHaveLength(1);
    expect(log.filter((entry) => entry.startsWith("upload "))).toHaveLength(1);
  });

  it("never saves guests or empty scores", async () => {
    const { storage, log } = fakeStorage();
    await createResultSaver(storage)(
      round({ players: [result(guest, 90_000), result(localUser("l1"), 0), result(apiUser("a1"), 0)] }),
    );
    expect(log).toEqual(["played song", "best "]);
  });

  it("only marks the songs of a medley as played", async () => {
    const { storage, log } = fakeStorage();
    await createResultSaver(storage)(round({ songHashes: ["one", "two", "three"], highscore: null }));
    expect(log).toEqual(["played one", "played two", "played three"]);
  });

  it("keeps online players' scores to itself without a lobby", async () => {
    const { storage, log } = fakeStorage();
    await createResultSaver(storage)(round({ lobbyToken: undefined }));
    expect(log).toEqual(["played song", "best ", "local l1 song hard 80000"]);
  });

  it("uploads with the token of the lobby the round was sung in", async () => {
    const { storage, uploads, log } = fakeStorage();
    await createResultSaver(storage)(round({ lobbyToken: "old-lobby" }));
    expect(uploads.map(({ token, score }) => [token, score])).toEqual([
      ["old-lobby", { hash: "song", difficulty: "hard", userId: "a1", score: 70_000 }],
    ]);
    expect(log.at(-1)).toBe("uploaded");
  });

  it("remembers the online bests from before uploading", async () => {
    const { storage, best, previousAnswers, log } = fakeStorage();
    previousAnswers(async () => [{ user: apiUser("a1"), score: 75_000 }]);
    await createResultSaver(storage)(round());
    expect(best.at(-1)).toEqual([{ user: apiUser("a1"), score: 75_000 }]);
    expect(log.indexOf("best a1:75000")).toBeLessThan(log.indexOf("upload a1 70000"));
  });

  it("uploads anyway when the scores from before take too long or fail", async () => {
    const slow = fakeStorage();
    slow.previousAnswers(() => new Promise(() => {}));
    const saving = createResultSaver(slow.storage)(round());
    await vi.advanceTimersByTimeAsync(PREVIOUS_SCORES_TIMEOUT_MS - 1);
    expect(slow.uploads).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    await saving;
    expect(slow.uploads).toHaveLength(1);

    const failing = fakeStorage();
    failing.previousAnswers(() => Promise.reject(new Error("offline")));
    await createResultSaver(failing.storage)(round());
    expect(failing.uploads).toHaveLength(1);
  });

  it("uploads everyone else when one upload fails", async () => {
    const { storage, uploads, uploadsAnswer, log } = fakeStorage();
    uploadsAnswer(async (score) => {
      if (score.userId === "a2") throw new Error("left the lobby");
    });
    await createResultSaver(storage)(
      round({ players: [result(apiUser("a1"), 1), result(apiUser("a2"), 2), result(apiUser("a3"), 3)] }),
    );
    expect(uploads.map((u) => u.score.userId)).toEqual(["a1", "a2", "a3"]);
    expect(log.at(-1)).toBe("uploaded");
  });

  it("gives up on an upload that takes too long", async () => {
    const { storage, uploads, uploadsAnswer, log } = fakeStorage();
    // Like a fetch: it only ends when aborted.
    uploadsAnswer(
      (_score, signal) =>
        new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason))),
    );
    let done = false;
    const saving = createResultSaver(storage)(round()).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(UPLOAD_TIMEOUT_MS - 1);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await saving;
    expect(uploads[0]?.signal.aborted).toBe(true);
    expect(log.at(-1)).toBe("uploaded");
  });
});
