import { differs, oracleProperty, pass } from "@tanstack/oracles";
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

const track = (title: string): SongRef => ({
  source: "local",
  title,
  artist: "Test",
  hash: title,
  txtPath: `/${title}`,
});
const histories = fc
  .record({
    before: fc.shuffledSubarray(["A", "B", "C", "D", "unavailable"], { minLength: 1 }),
    mode: fc.constantFrom("single", "medley", "cancel"),
    retry: fc.boolean(),
    requests: fc.array(fc.constantFrom("A", "B", "C", "D", "extra"), { maxLength: 4 }),
  })
  .filter(
    ({ before, mode }) => before.filter((title) => title !== "unavailable").length >= (mode === "single" ? 1 : 2),
  );

// A performance reserves a subset of the original order. Completing it consumes that subset.
// Cancelling restores it. Calculate the final order directly rather than simulating splices.
function model({ before, mode, retry, requests }: History) {
  const playable = before.filter((title) => title !== "unavailable");
  const reserved = mode === "single" ? playable.slice(0, 1) : playable;
  const remaining = before.filter((title) => !reserved.includes(title));
  const restored = mode === "cancel" || retry;
  const waiting = [...new Set([...(restored ? before : remaining), ...requests])];
  return {
    reserved,
    waiting,
    next: waiting.find((title) => title !== "unavailable") ?? null,
    current: false,
    originalRows: restored ? before : remaining,
  };
}

function playRound({ before, mode, retry, requests }: History) {
  const queue = createQueueSession((ref) => ref.title !== "unavailable");
  queue.addMany(before.map(track));
  flush();
  const original = new Map(queue.state().upcoming.map((row) => [row.id, row.ref?.title]));
  const opening = mode === "single" ? queue.next() : queue.stageMedley(queue.medleySongs());
  if (!opening) return;
  const reserved = opening.medley ? opening.medley.map(({ song }) => song.ref.title) : [opening.ref.title];
  if (mode !== "cancel" && !queue.play(opening.id, [])) return;
  for (const title of requests) queue.request("Pat", "Pat", track(title), "open");
  if (mode === "cancel") {
    if (!queue.cancelMedley(opening.id)) return;
  } else {
    queue.leave(opening.id, retry);
  }
  flush();
  const { upcoming, current } = queue.state();
  return {
    reserved,
    waiting: upcoming.map((row) => row.ref?.title),
    next: queue.next()?.ref?.title ?? null,
    current: !!current,
    originalRows: upcoming.filter((row) => original.has(row.id)).map((row) => original.get(row.id)),
  };
}

// The existing tests specify rollback with unrelated additions. The separate experiment also asks
// what should happen when the phone requested the very song that's about to be restored.
const collisions = import.meta.env.MODE === "collisions";
const distinctAdditions = histories.filter(
  ({ before, mode, retry, requests }) =>
    (mode !== "cancel" && !retry) || requests.every((title) => !before.includes(title)),
);

oracleProperty<History, ReturnType<typeof model>>({
  id: "queue-playback",
  owns: ["apps/game/src/lib/queue/session.ts#createQueueSession"],
  law: {
    statement:
      "A cancelled or failed round restores the original order. New phone requests remain queued, with at most one waiting copy of a full song.",
    authority:
      "The waiting-song and restoration examples in session.test.ts and session.property.test.ts. Same-song rollback is a proposed rule, not yet decided.",
    limits: collisions
      ? "Includes requests for a reserved song."
      : "One round, no singer assignments. During rollback, only unrelated additions.",
  },
  histories: {
    arbitrary: collisions ? histories : distinctAdditions,
    runs: 100,
    fixedSeeds: [142],
    measured: ["single", "medley", "cancel", "failed playback", "phone request"],
    fixed: [
      { name: "restore", history: { before: ["A", "unavailable", "B"], mode: "medley", retry: true, requests: ["C"] } },
      { name: "encore", history: { before: ["A", "B"], mode: "single", retry: false, requests: ["A", "A"] } },
      ...(collisions
        ? (["single", "medley", "cancel"] as const).map((mode) => ({
            name: `overlap ${mode}`,
            history: { before: mode === "single" ? ["A"] : ["A", "B"], mode, retry: true, requests: ["A"] },
          }))
        : []),
    ],
  },
  model,
  reached({ mode, retry, requests }, trace) {
    if (!trace.length) return [];
    return [
      mode,
      ...(mode !== "cancel" && retry ? ["failed playback"] : []),
      ...(requests.length ? ["phone request"] : []),
    ];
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
      name: "restored songs lose their original occurrence IDs",
      history: { fixed: "restore" },
      law: "playback",
      corrupt: (trace) =>
        trace.map(({ checkpoint, value }) => ({ checkpoint, value: { ...(value as object), originalRows: [] } })),
    },
  ],
});
