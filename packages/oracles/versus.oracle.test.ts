/** Everyone meets once per tournament. Only scored, non-silent duels advance a pair and
 * reset its jokers. Check the standings after each return, not the reel or controller input. */
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import * as fc from "fast-check";
import { vi } from "vitest";

import { generateMatchups, type Matchup } from "~/lib/party/versus/matchup";
import {
  calculateStandings,
  emptyState,
  resolveDuel,
  songChoices,
  spendJoker,
  type State,
} from "~/lib/party/versus/rounds";
import { localUser } from "~/test/players";
import { practiceSong } from "~/test/songs";

const ids = (count: number) => Array.from({ length: count }, (_, i) => String(i));
const pairId = (pair: Matchup) =>
  pair
    .map((p) => p.id)
    .toSorted((a, b) => a.localeCompare(b))
    .join(":");

// Compare to the set of unordered combinations, independent of the rotation algorithm.
oracleProperty({
  id: "versus-schedule",
  owns: ["apps/game/src/lib/party/versus/matchup.ts#generateMatchups"],
  law: {
    statement: "Every pair meets once. Nobody sings twice within the same tournament round.",
    authority: "Versus requires every player to meet every other player (validatePartyStart in common.ts).",
    limits: "Two to ten distinct players, no claim about random order or microphone availability.",
  },
  histories: [2, 3, 4, 5, 6, 7, 8, 9, 10],
  label: (count) => `${count} singers`,
  model: (count) => ({
    pairs: ids(count).flatMap((a, i) =>
      ids(count)
        .slice(i + 1)
        .map((b) => `${a}:${b}`),
    ),
    distinct: true,
  }),
  driver(count, observe) {
    const schedule = generateMatchups(ids(count).map(localUser));
    const size = Math.floor(count / 2);
    let distinct = true;
    for (let i = 0; i < schedule.length; i += size) {
      const players = schedule
        .slice(i, i + size)
        .flat()
        .map((p) => p.id);
      if (new Set(players).size !== size * 2) distinct = false;
    }
    observe("draw", { pairs: schedule.map(pairId).toSorted((a, b) => a.localeCompare(b)), distinct });
  },
  check: (_, trace, expected) => differs("draw", "pairings", trace[0]?.value, expected) ?? pass,
  calibrations: [
    {
      name: "misses a pair after a bye",
      history: { enumerated: 1 },
      law: "pairings",
      corrupt: (trace) =>
        trace.map(({ checkpoint, value }) => ({ checkpoint, value: { ...(value as object), pairs: ["0:1", "1:2"] } })),
    },
  ],
});

// Use a known three-player schedule, not the production draw, to attribute the two sides.
const pairs = [
  ["a", "b"],
  ["a", "c"],
  ["b", "c"],
] as const;
const players = ["a", "b", "c"].map(localUser);
const attempt = fc.record({
  joker: fc.constantFrom(null, 0, 1),
  outcome: fc.oneof(
    fc.constantFrom("failed", "aborted"),
    fc.tuple(fc.integer({ min: 0, max: 100_000 }), fc.integer({ min: 0, max: 100_000 })),
  ),
});
const histories = fc.array(attempt, { minLength: 1, maxLength: 12 });
type History = typeof histories extends fc.Arbitrary<infer H> ? H : never;

// Each singer has a column on a paper scorecard. Rank = 1 + the number strictly ahead,
// including both players of a shared place. A positive draw is a win for each side.
function model(history: History) {
  const cards = players.map(({ id }) => ({ id, wins: 0, played: 0, totalScore: 0, form: [] as string[] }));
  const log = [];
  let done = 0;
  let jokers = [0, 0];
  const failed: string[] = [],
    played: string[] = [];
  for (const [i, { joker, outcome }] of history.entries()) {
    const pair = pairs[done];
    if (!pair) break;
    if (joker !== null) jokers[joker]!++;
    if (outcome === "failed") failed.push(String(i));
    if (Array.isArray(outcome)) {
      played.push(String(i));
      const best = Math.max(outcome[0], outcome[1]);
      if (best > 0) {
        for (const [side, id] of pair.entries()) {
          const card = cards.find((c) => c.id === id)!;
          card.played++;
          card.totalScore += outcome[side]!;
          const won = outcome[side] === best;
          if (won) card.wins++;
          card.form.push(outcome[0] === outcome[1] ? "draw" : won ? "win" : "lose");
        }
        done++;
        jokers = [0, 0];
      }
    }
    const standings = cards.map((card) => ({
      ...card,
      form: [...card.form],
      rank:
        1 +
        cards.filter(
          (other) => other.wins > card.wins || (other.wins === card.wins && other.totalScore > card.totalScore),
        ).length,
    }));
    log.push({
      standings: standings.toSorted((a, b) => a.rank - b.rank),
      remaining: pairs.slice(done).map((pair) => pair.join(":")),
      jokers: [...jokers],
      failed: [...failed],
      played: [...played],
    });
  }
  return log;
}

function run(history: History) {
  let state: State = {
    ...emptyState(),
    playing: true,
    players,
    matchups: pairs.map(([a, b]) => [localUser(a), localUser(b)]),
  };
  const log = [];
  for (const [i, { joker, outcome }] of history.entries()) {
    const pair = state.matchups[0];
    if (!pair) break;
    if (joker !== null) state = spendJoker(state, joker);
    const song = { ...practiceSong, hash: String(i) };
    state = resolveDuel(
      state,
      Array.isArray(outcome)
        ? { kind: "scored", song, players: pair, scores: outcome }
        : outcome === "failed"
          ? { kind: "failed", song }
          : { kind: "aborted" },
    );
    const standings = calculateStandings(players, state.rounds).map(({ user, ...standing }) => ({
      id: user.id,
      ...standing,
    }));
    log.push({
      standings,
      remaining: state.matchups.map(pairId),
      jokers: [...state.spentJokers],
      failed: [...state.failedSongs],
      played: state.playedSongs.map((song) => song.hash),
    });
  }
  return log;
}

const retries: History = [
  { joker: 0, outcome: "failed" },
  { joker: 1, outcome: "aborted" },
  { joker: null, outcome: [0, 0] },
  { joker: null, outcome: [1, 1] },
];
const tied: History = [
  { joker: null, outcome: [50, 50] },
  { joker: null, outcome: [1, 0] },
  { joker: 0, outcome: [1, 0] },
];
oracleProperty<History, ReturnType<typeof model>>({
  id: "versus-results",
  owns: ["apps/game/src/lib/party/versus/rounds.ts"],
  law: {
    statement:
      "Failure, cancellation and silence leave the pair and joker counts intact. Score by wins including draws, then total points. Equal players share rank.",
    authority: "Versus round and standings contracts in rounds.ts and rounds.test.ts.",
    limits:
      "Three players, at most twelve legal spends with a 15-joker budget, unique song per attempt. No checks on animation or input gating.",
  },
  histories: {
    arbitrary: histories,
    runs: 80,
    fixedSeeds: [142],
    states: ["retry chain", "shared first"],
    constructed: [
      { name: "retries", enters: ["retry chain"], build: (base) => [...retries, ...base.slice(0, 8)] },
      {
        name: "shared first",
        enters: ["shared first"],
        build: (base) => tied.map((step, i) => ({ ...step, joker: base[i]?.joker ?? null })),
      },
    ],
    fixed: [
      { name: "shared first", history: tied },
      { name: "retries", history: retries },
    ],
  },
  reached(_, trace) {
    const rows = trace[0]!.value as ReturnType<typeof model>;
    const states = [];
    if (
      rows[2]?.remaining.length === 3 &&
      rows[2].played.length === 1 &&
      rows[2].failed.length === 1 &&
      rows[2].jokers.join() === "1,1"
    )
      states.push("retry chain");
    if (
      rows
        .at(-1)
        ?.standings.map((row) => row.rank)
        .join() === "1,1,3"
    )
      states.push("shared first");
    return states;
  },
  model,
  driver(history, observe) {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      observe("scorecards", run(history));
    } finally {
      warn.mockRestore();
    }
  },
  check: (_, trace, expected) => differs("scorecards", "results", trace[0]?.value, expected) ?? pass,
  calibrations: [
    {
      name: "refunds jokers on a silent round",
      history: { fixed: "retries" },
      law: "results",
      corrupt: (trace) =>
        trace.map(({ checkpoint, value }) => {
          const rows = structuredClone(value as ReturnType<typeof model>);
          rows[2]!.jokers = [0, 0];
          return { checkpoint, value: rows };
        }),
    },
  ],
});

// Exhaust all subsets of a three-song pool and each possible current song. The last
// played song is the fallback exclusion between rounds, not another veto during a spin.
const pool = ["a", "b", "c"].map((hash) => ({ ...practiceSong, hash }));
oracleProperty({
  id: "versus-song-choice",
  owns: ["apps/game/src/lib/party/versus/rounds.ts#songChoices"],
  law: {
    statement: "Prefer unseen songs and avoid the current or just-played song when there is an alternative.",
    authority: "Versus promises another song for a silent round and a new song for a joker.",
    limits: "One to three available songs, failed songs already removed. Checks candidates, not random selection.",
  },
  histories: [1, 2, 3].flatMap((count) =>
    Array.from({ length: 2 ** count }, (_, mask) =>
      [null, ...ids(count).map(Number)].map((current) => ({ count, mask, current })),
    ).flat(),
  ),
  label: ({ count, mask, current }) => `${count} songs, played mask ${mask}, current ${current ?? "none"}`,
  model: ({ count, mask, current }) => {
    const songs = Array.from({ length: count }, (_, i) => i);
    const avoid = current ?? songs.findLast((i) => mask & (1 << i));
    const costs = songs.map((i) => (i === avoid ? 2 : Number(!!(mask & (1 << i)))));
    return songs.filter((i) => costs[i] === Math.min(...costs));
  },
  driver({ count, mask, current }, observe) {
    const available = pool.slice(0, count);
    const played = available.filter((_, i) => mask & (1 << i));
    observe(
      "choices",
      songChoices(available, played, current === null ? null : available[current]).map((song) => pool.indexOf(song)),
    );
  },
  check: (_, trace, expected) => differs("choices", "draw", trace[0]?.value, expected) ?? pass,
  calibrations: [
    {
      name: "repeats the last song with two available",
      history: { enumerated: 13 },
      law: "draw",
      corrupt: (trace) => trace.map(({ checkpoint }) => ({ checkpoint, value: [0, 1] })),
    },
  ],
});
