import { differs, oracleProperty, pass, type Observation } from "@tanstack/oracles";
import * as fc from "fast-check";
import { flush } from "solid-js";

import type { SongRef } from "~/lib/library/types";
import { createQueueSession } from "~/lib/queue/session";

const song = (title: string): SongRef => ({
  source: "local",
  title,
  artist: "Test",
  hash: title,
  txtPath: `/${title}`,
});
const track = fc.constantFrom("A", "B", "C", "D", "E", "F", "G");
const guest = fc.constantFrom("Pat", "Sam", "Lee");

type Step = ["vote" | "withdraw", string, string] | ["add" | "approve" | "reject" | "remove" | "up" | "down", string];

const command: fc.Arbitrary<Step> = fc.oneof(
  { weight: 4, arbitrary: fc.tuple(fc.constantFrom("vote", "withdraw"), track, guest) },
  { weight: 6, arbitrary: fc.tuple(fc.constantFrom("add", "approve", "reject", "remove", "up", "down"), track) },
);

// A pencil-and-paper guest list. No production IDs, queue helpers or state snapshots.
function model(history: Step[]) {
  const waiting: string[] = [];
  const ballot = new Map<string, Set<string>>();
  const credits = new Map<string, string>();
  return history.map(([action, title, who]) => {
    const voters = ballot.get(title) ?? new Set<string>();
    const index = waiting.indexOf(title);
    let changed = false;
    switch (action) {
      case "vote": {
        const used = [...ballot.values()].filter((names) => names.has(who)).length;
        if (index < 0 && !voters.has(who) && used < 5) {
          ballot.set(title, voters.add(who));
          changed = true;
        }
        break;
      }
      case "withdraw":
        changed = voters.delete(who);
        if (!voters.size) ballot.delete(title);
        break;
      case "reject":
        changed = ballot.delete(title);
        break;
      case "approve":
      case "add":
        if (index < 0 && (action === "add" || voters.size > 0)) {
          waiting.push(title);
          credits.set(title, [...voters].join(", "));
          ballot.delete(title);
          changed = true;
        }
        break;
      case "remove":
        if (index >= 0) {
          waiting.splice(index, 1);
          changed = true;
        }
        break;
      case "up":
      case "down": {
        const neighbor = index + (action === "up" ? -1 : 1);
        if (index >= 0 && waiting[neighbor] !== undefined) {
          waiting[index] = waiting[neighbor];
          waiting[neighbor] = title;
          changed = true;
        }
      }
    }
    return {
      changed,
      counts: [waiting.length, ballot.size],
      waiting: waiting.map((title) => [title, credits.get(title)]),
      requests: [...ballot].map(([title, names]) => [title, ...names]),
    };
  });
}

function drive(history: Step[], observe: (checkpoint: string, value: unknown) => void) {
  const queue = createQueueSession(() => true);
  for (const [i, [action, title, who]] of history.entries()) {
    const before = queue.state();
    const row = before.upcoming.find((item) => item.ref?.title === title)?.id ?? "gone";
    const request = before.requests.find((item) => item.ref.title === title)?.id ?? "gone";
    let changed: boolean;
    switch (action) {
      case "vote":
        changed = queue.request(who, who, song(title), "approval");
        break;
      case "withdraw":
        changed = queue.review(request, false, who);
        break;
      case "approve":
        changed = queue.review(request, true);
        break;
      case "reject":
        changed = queue.review(request, false);
        break;
      case "add":
        changed = queue.add(song(title)) !== undefined;
        break;
      case "remove":
        changed = queue.remove(row);
        break;
      case "up":
        changed = queue.move(row, -1);
        break;
      case "down":
        changed = queue.move(row, 1);
        break;
    }
    flush();
    const { upcoming, requests } = queue.state();
    observe(`${i + 1}: ${action} ${title}`, {
      changed,
      counts: [queue.count(), queue.requestCount()],
      waiting: upcoming.map((item) => [item.ref?.title, item.requester ?? ""]),
      requests: requests.map((item) => [item.ref.title, ...item.voters.map((voter) => voter.userId)]),
    });
  }
}

function compare(law: string, observations: readonly Observation[], expected: readonly unknown[]) {
  for (const [i, observation] of observations.entries()) {
    const mismatch = differs(observation.checkpoint, law, observation.value, expected[i]);
    if (mismatch) return mismatch;
  }
  return differs("steps", law, observations.length, expected.length) ?? pass;
}

oracleProperty<Step[], ReturnType<typeof model>>({
  id: "queue-ballot",
  owns: ["apps/game/src/lib/queue/session.ts#createQueueSession"],
  law: {
    statement:
      "Each guest gets five distinct votes. Approval or a TV add consumes the ballot and appends the song once. Edits preserve other rows in order.",
    authority: "The guest limits, withdrawal, approval and queue ordering examples in session.test.ts.",
    limits:
      "Available local songs, approval mode, no singers or running round. The seven-song catalog cannot reach the global request limit.",
  },
  histories: {
    arbitrary: fc.array(command, { minLength: 1, maxLength: 32 }),
    runs: 100,
    fixedSeeds: [142],
    measured: ["joint request", "withdrawal", "vote declined"],
    fixed: [
      {
        name: "shared vote",
        history: [
          ["vote", "A", "Sam"],
          ["vote", "A", "Pat"],
          ["withdraw", "A", "Sam"],
          ["approve", "A"],
          ["approve", "A"],
        ],
      },
      {
        name: "guest limit",
        history: [...Array.from("ABCDEF", (title): Step => ["vote", title, "Pat"]), ["add", "B"], ["vote", "F", "Pat"]],
      },
    ],
  },
  model,
  reached(history, trace, expected) {
    const states = new Set<string>();
    for (const [i, step] of expected.entries()) {
      if (!trace[i]) break;
      if (step.requests.some((row) => row.length > 2)) states.add("joint request");
      if (history[i]?.[0] === "withdraw" && step.changed) states.add("withdrawal");
      if (history[i]?.[0] === "vote" && !step.changed) states.add("vote declined");
    }
    return states;
  },
  driver: (history, observe) => {
    try {
      drive(history, observe);
    } catch (error) {
      observe("unexpected error", error instanceof Error ? error.message : String(error));
    }
  },
  check: (_, trace, expected) => compare("ballot", trace, expected),
  calibrations: [
    {
      name: "approval that silently loses the song",
      history: { fixed: "shared vote" },
      law: "ballot",
      corrupt: (trace) =>
        trace.map((item, index) =>
          index === 3 ? { ...item, value: { changed: true, counts: [0, 0], waiting: [], requests: [] } } : item,
        ),
    },
  ],
});

// Short random sequences rarely fill the global quota. Exercise both sources of guest slots
// and a mixed queue explicitly. A second vote is not a new song.
oracleProperty({
  id: "queue-capacity",
  owns: ["apps/game/src/lib/queue/session.ts#createQueueSession"],
  law: {
    statement:
      "Guests share 50 slots across direct and pending songs. Further votes and host additions don't consume a slot.",
    authority: "The 50-song guest cap and control exemption in the queue request policy.",
    limits: "Ten guests with five distinct songs each, one new guest and a host. No playback.",
  },
  histories: [0, 25, 50],
  label: (direct) => `${direct} direct, ${50 - direct} pending`,
  model: (direct) => [50, false, direct < 50, true, true],
  driver(direct, observe) {
    const queue = createQueueSession(() => true);
    queue.add(song("TV"));
    for (let i = 0; i < 50; i++) {
      const phone = `guest-${i % 10}`;
      queue.request(phone, phone, song(String(i)), i < direct ? "open" : "approval");
    }
    flush();
    observe("admitted", queue.count() - 1 + queue.requestCount());
    observe("full", queue.request("new", "New", song("51"), "open"));
    observe("another vote", queue.request("new", "New", song("49"), "approval"));
    observe("full control", queue.request("host", "Host", song("Host"), "control"));
    if (direct > 0) queue.remove(queue.state().upcoming[1]!.id);
    else queue.review(queue.state().requests[0]!.id, false);
    observe("slot freed", queue.request("new", "New", song("52"), "approval"));
  },
  check: (_, trace, expected) => compare("capacity", trace, expected),
  calibrations: [
    {
      name: "admits song 51",
      history: { enumerated: 1 },
      law: "capacity",
      corrupt: (trace) => trace.map((item) => (item.checkpoint === "full" ? { ...item, value: true } : item)),
    },
  ],
});
