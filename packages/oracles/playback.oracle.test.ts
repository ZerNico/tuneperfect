/** One round reserves songs, not the right to reject future requests. On rollback an overlapping
 * request adds credit to the original row, not another row or another singer. On success it is an encore.
 * This checks the queue directly, not media failures, signaling, or edits other than phone additions. */
import { differs, oracleProperty, pass, type Observation } from "@tanstack/oracles";
import * as fc from "fast-check";
import { flush } from "solid-js";

import type { SongRef } from "~/lib/library/types";
import { createQueueSession } from "~/lib/queue/session";

interface History {
  before: string[];
  mode: "single" | "medley" | "cancel";
  retry: boolean;
  requests: string[];
}

// Titles are unique local song keys here. An unavailable row tests position restoration around a
// skipped song. There must be a playable single or at least two playable songs for a medley.
const histories: fc.Arbitrary<History> = fc
  .record({
    before: fc.shuffledSubarray(["A", "B", "C", "D", "unavailable"], { minLength: 1 }),
    mode: fc.constantFrom("single", "medley", "cancel"),
    retry: fc.boolean(),
    requests: fc.array(fc.constantFrom("A", "B", "C", "D", "extra"), { maxLength: 4 }),
  })
  .filter(
    ({ before, mode }) => before.filter((title) => title !== "unavailable").length >= (mode === "single" ? 1 : 2),
  );

// Derive the order from the original list, not the implementation's saved positions or splices.
// A request only gets credit if the song wasn't already waiting as a full song when it arrived.
function model({ before, mode, retry, requests }: History) {
  const playable = before.filter((title) => title !== "unavailable");
  const reserved = mode === "single" ? playable.slice(0, 1) : playable;
  const remaining = before.filter((title) => !reserved.includes(title));
  const restored = mode === "cancel" || retry;
  const originals = restored ? before : remaining;
  const accepted = [...new Set(requests)].filter((title) => !remaining.includes(title));
  const order = [...new Set([...originals, ...accepted])];
  const rows = order.map((title) => {
    const original = originals.includes(title);
    const retried = original && reserved.includes(title) && mode === "single";
    const requested = accepted.includes(title);
    return {
      title,
      original,
      credit: retried && requested ? "Sam, Pat" : retried ? "Sam" : requested ? "Pat" : null,
      singer: retried ? "local:original" : original ? null : "user:pat",
    };
  });
  // Sam owns the original single only on retry. Pat owns each granted request even if it merged.
  const free = { sam: mode === "single" && retry ? 4 : 5, pat: 5 - accepted.length };
  return {
    reserved,
    accepted,
    rows,
    next: order.find((title) => title !== "unavailable") ?? null,
    current: false,
    free,
  };
}

const track = (title: string): SongRef => ({
  source: "local",
  title,
  artist: "Test",
  hash: title,
  txtPath: `/${title}`,
});

// Sam requested the single. Pat asks to sing each phone addition. Medley originals are unassigned.
// Observe the accepted requests before rollback, then the committed rows after one Solid flush.
function playRound({ before, mode, retry, requests }: History) {
  const queue = createQueueSession((ref) => ref.title !== "unavailable");
  const single = mode === "single" && before.find((title) => title !== "unavailable");
  for (const title of before) {
    if (title === single) queue.request("sam", "Sam", track(title), "open");
    else queue.add(track(title));
  }
  flush();
  const original = new Map(queue.state().upcoming.map((row) => [row.id, row.ref?.title]));
  const opening = mode === "single" ? queue.next() : queue.stageMedley(queue.medleySongs());
  if (!opening) return;
  const reserved = opening.medley ? opening.medley.map(({ song }) => song.ref.title) : [opening.ref.title];
  if (mode !== "cancel" && !queue.play(opening.id, [{ id: "local:original", kind: "wired" }])) return;
  const accepted = requests.filter((title) =>
    queue.request("pat", "Pat", track(title), "open", [{ id: "user:pat", kind: "phone" }]),
  );
  if (mode === "cancel") {
    if (!queue.cancelMedley(opening.id)) return;
  } else {
    queue.leave(opening.id, retry);
  }
  flush();
  const { upcoming, current } = queue.state();
  // Probe quota through new, distinct requests, not the queue's private accounting fields.
  function freeSlots(id: string) {
    for (let i = 0; i <= 5; i++) {
      if (!queue.request(id, id, track(`${id}-${i}`), "open")) return i;
    }
    return 6;
  }
  return {
    reserved,
    accepted,
    rows: upcoming.map((row) => ({
      title: row.ref?.title,
      original: original.has(row.id) && original.get(row.id) === row.ref?.title,
      credit: row.requester ?? null,
      singer: row.lineup?.[0]?.id ?? null,
    })),
    next: queue.next()?.ref?.title ?? null,
    current: !!current,
    free: { sam: freeSlots("sam"), pat: freeSlots("pat") },
  };
}

// Keep calibrations bound to specific regressions. A failure at an unrelated checkpoint must not pass one.
function corruptRows(trace: readonly Observation[], change: (rows: ReturnType<typeof model>["rows"]) => unknown) {
  return trace.map(({ checkpoint, value }) => {
    const result = value as ReturnType<typeof model>;
    return { checkpoint, value: { ...result, rows: change(result.rows) } };
  });
}

oracleProperty<History, ReturnType<typeof model>>({
  id: "queue-playback",
  owns: ["apps/game/src/lib/queue/session.ts#createQueueSession"],
  law: {
    statement:
      "Rollback restores the original occurrence and lineup once, crediting both guests against their limits. Success keeps a separate encore.",
    authority:
      "The agreed collision policy in packages/oracles/README.md and the queue restoration examples in session.test.ts.",
    limits:
      "One single or local medley, up to four open requests by Pat, no intervening edits or changes to availability.",
  },
  histories: {
    arbitrary: histories,
    runs: 100,
    fixedSeeds: [142],
    states: ["single retry", "medley retry", "cancelled medley", "encore"],
    constructed: [
      {
        name: "retry single",
        enters: ["single retry"],
        build: (base) => ({
          ...base,
          mode: "single",
          before: ["A", "unavailable"],
          retry: true,
          requests: ["A", ...base.requests.slice(0, 3)],
        }),
      },
      {
        name: "retry medley",
        enters: ["medley retry"],
        build: (base) => ({
          ...base,
          mode: "medley",
          before: ["A", "unavailable", "B"],
          retry: true,
          requests: ["B", ...base.requests.slice(0, 3)],
        }),
      },
      {
        name: "back",
        enters: ["cancelled medley"],
        build: (base) => ({
          ...base,
          mode: "cancel",
          before: ["A", "B"],
          requests: ["A", ...base.requests.slice(0, 3)],
        }),
      },
      {
        name: "completed",
        enters: ["encore"],
        build: (base) => ({
          ...base,
          mode: "single",
          before: ["A"],
          retry: false,
          requests: ["A", ...base.requests.slice(0, 3)],
        }),
      },
    ],
    fixed: [
      { name: "overlap single", history: { before: ["A"], mode: "single", retry: true, requests: ["A"] } },
      { name: "overlap medley", history: { before: ["D", "C"], mode: "medley", retry: true, requests: ["C"] } },
      { name: "overlap cancel", history: { before: ["A", "B"], mode: "cancel", retry: false, requests: ["A"] } },
      { name: "encore", history: { before: ["A", "B"], mode: "single", retry: false, requests: ["A", "A"] } },
    ],
  },
  model,
  reached({ mode, retry }, trace) {
    const actual = trace[0]?.value as ReturnType<typeof playRound>;
    if (!actual?.accepted?.some((title) => actual.reserved.includes(title))) return [];
    if (mode === "cancel") return ["cancelled medley"];
    return [retry ? `${mode} retry` : "encore"];
  },
  driver(history, observe) {
    try {
      observe("after round", playRound(history));
    } catch (error) {
      observe("after round", { error: error instanceof Error ? error.message : String(error) });
    }
  },
  check: (_, trace, expected) => differs("after round", "playback", trace[0]?.value, expected) ?? pass,
  calibrations: [
    {
      name: "duplicates restored song",
      history: { fixed: "overlap cancel" },
      law: "playback",
      corrupt: (trace) => corruptRows(trace, (rows) => [...rows, rows[0]]),
    },
    {
      name: "drops request credit",
      history: { fixed: "overlap single" },
      law: "playback",
      corrupt: (trace) => corruptRows(trace, (rows) => rows.map((row) => ({ ...row, credit: "Sam" }))),
    },
    {
      name: "gives the later requester an extra slot",
      history: { fixed: "overlap single" },
      law: "playback",
      corrupt: (trace) =>
        trace.map(({ checkpoint, value }) => ({
          checkpoint,
          value: { ...(value as ReturnType<typeof model>), free: { sam: 4, pat: 5 } },
        })),
    },
    {
      name: "replaces original singer",
      history: { fixed: "overlap single" },
      law: "playback",
      corrupt: (trace) => corruptRows(trace, (rows) => rows.map((row) => ({ ...row, singer: "user:pat" }))),
    },
  ],
});
