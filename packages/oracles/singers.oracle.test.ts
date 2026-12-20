/** Picks belong to one song, while the TV remembers identities but not duet parts. Only the
 * singers who can still take their spots count towards the split between the two lyric bars.
 * Start with validated choices, then let the roster, microphones or chart change before play. */
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import * as fc from "fast-check";
import { flush } from "solid-js";

import { assignSinger, type Lineup, resolveLineup, seatedLineup } from "~/lib/queue/lineup";
import { createQueueSession } from "~/lib/queue/session";
import type { User } from "~/lib/types";
import { apiUser, guest, localUser, selection } from "~/test/players";

const online = fc.constantFrom("user:pat", "user:lee");
const part = fc.constantFrom(null, 0, 1);
// Two wired microphones, then two phones. Named picks move, anonymous guests can repeat.
const edits = fc.array(
  fc.oneof(
    fc.tuple(fc.constantFrom(0, 1), fc.oneof(online, fc.constantFrom("guest", "local:pat")), part),
    fc.tuple(fc.constantFrom(2, 3), online, part),
  ),
  { maxLength: 8 },
);
const histories = fc.record({
  remembered: edits,
  picked: edits,
  departed: fc.subarray(["local:pat", "user:pat", "user:lee"]),
  phones: fc.boolean(),
  duet: fc.boolean(),
});
type History = typeof histories extends fc.Arbitrary<infer H> ? H : never;

// Read the edit log backwards: a spot's last assignment stands unless a named player
// moved later. Neither clearing their old spot nor replacing them revives an earlier pick.
const positions = [0, 1, 2, 3];
function lastChoices(log: History["picked"]) {
  return positions.map((spot) => {
    const last = log.findLast((choice) => choice[0] === spot);
    if (!last || (last[1] !== "guest" && log.findLast((choice) => choice[1] === last[1]) !== last)) return null;
    return last;
  });
}

function model({ remembered, picked, departed, phones, duet }: History) {
  const usual = lastChoices(remembered).map((choice) => choice?.[1] ?? null);
  const choices = lastChoices(picked);
  const present = positions.flatMap((spot) => {
    const pick = choices[spot];
    const id = pick?.[1] ?? usual[spot];
    if (!id || departed.includes(id) || (!phones && spot >= 2)) return [];
    if (!pick && id !== "guest" && choices.some((other) => other?.[1] === id)) return [];
    if (!duet && pick?.[2] === 1) return [];
    return [{ spot, id, part: pick?.[2] }];
  });
  const singers = present.map(({ spot, id, part }, i) => ({
    spot,
    id,
    voice: part ?? Number(duet && i >= Math.ceil(present.length / 2)),
  }));
  const carry =
    picked.length || !present.length
      ? usual
      : positions.map((spot) => present.find((s) => s.spot === spot)?.id ?? null);
  return { singers, carry: carry.map((id) => (id ? [id, null] : null)) };
}

const users = new Map<string, User>([
  ["local:pat", localUser("pat")],
  ["user:pat", apiUser("pat")],
  ["user:lee", apiUser("lee")],
  ["guest", guest],
] as const);
const wired = selection(guest).microphone;
const phone = { kind: "phone", color: "red" } as const;
const spots = [wired, wired, phone, phone];
function draft(log: History["picked"]) {
  return log.reduce<Lineup>(
    (lineup, [spot, id, voice]) =>
      assignSinger(lineup, spot, spots[spot]!, { player: users.get(id)!, voice: voice ?? undefined }),
    [],
  );
}

function run({ remembered, picked, departed, phones, duet }: History) {
  const queue = createQueueSession(() => true);
  queue.remember(draft(remembered));
  const song = { source: "usdb", songId: 1, title: "A", artist: "Test" } as const;
  if (picked.length) queue.request("host", "Host", song, "control", draft(picked));
  else queue.add(song);
  flush();
  const item = queue.next()!;
  const lineup = queue.lineupOf(item);
  const roster = [...users].filter(([id]) => !departed.includes(id)).map(([, user]) => user);
  const resolved = resolveLineup(lineup, phones ? spots : spots.slice(0, 2), roster, duet ? 2 : 1);
  const singers = resolved.flatMap((singer, spot) =>
    singer ? [{ spot, id: [...users].find(([, user]) => user === singer.player)?.[0], voice: singer.voice }] : [],
  );
  if (singers.length) {
    if (!queue.play(item.id, seatedLineup(lineup, resolved))) throw new Error("Playable lineup rejected");
    queue.leave(item.id);
  }
  const carry = positions.map((i) => {
    const slot = queue.remembered()[i];
    return slot ? [slot.id, slot.voice ?? null] : null;
  });
  return { singers, carry };
}

const departedThird: History = {
  remembered: [
    [0, "local:pat", 1],
    [1, "guest", null],
    [2, "user:pat", null],
  ],
  picked: [],
  departed: ["user:pat"],
  phones: true,
  duet: true,
};
oracleProperty<History, ReturnType<typeof model>>({
  id: "queue-singers",
  owns: ["apps/game/src/lib/queue/lineup.ts", "apps/game/src/lib/queue/session.ts#createQueueSession"],
  law: {
    statement:
      "Named singers move, guests can repeat. Resolve automatic parts by active position. A phone pick never changes the next song's remembered singers.",
    authority:
      "The active-position examples in session.test.ts, duet.test.ts and the one-song picks in webrtc/queue.test.ts.",
    limits:
      "Four configured spots, one or two parts. Validated picks followed by departing players or removed phone slots, not live WebRTC delivery.",
  },
  histories: {
    arbitrary: histories,
    runs: 100,
    fixedSeeds: [142],
    states: ["departed third", "moved pick", "two guests"],
    constructed: [
      {
        name: "third leaves",
        enters: ["departed third"],
        build: (base) => ({
          ...departedThird,
          phones: base.phones,
          remembered: [...base.remembered.slice(0, 3), [3, "user:lee", null], ...departedThird.remembered],
          departed: ["user:pat", "user:lee"],
        }),
      },
      {
        name: "move across mics",
        enters: ["moved pick"],
        build: (base) => ({
          ...base,
          phones: true,
          departed: [],
          picked: [...base.picked.slice(0, 6), [0, "user:pat", null], [2, "user:pat", 0]],
        }),
      },
      {
        name: "guests",
        enters: ["two guests"],
        build: (base) => ({ ...base, picked: [...base.picked.slice(0, 6), [0, "guest", null], [1, "guest", null]] }),
      },
    ],
    fixed: [{ name: "third leaves", history: departedThird }],
  },
  model,
  reached({ departed, picked, remembered }, trace) {
    const { singers } = trace[0]!.value as ReturnType<typeof model>;
    const states = [];
    if (
      departed.includes("user:pat") &&
      remembered.some(([spot, id]) => spot === 2 && id === "user:pat") &&
      singers.length === 2
    )
      states.push("departed third");
    if (
      picked.some(([spot, id]) => spot === 0 && id === "user:pat") &&
      singers.some((s) => s.spot === 2 && s.id === "user:pat")
    )
      states.push("moved pick");
    if (singers.filter((s) => s.id === "guest").length === 2) states.push("two guests");
    return states;
  },
  driver(history, observe) {
    observe("selection and carry", run(history));
  },
  check: (_, trace, expected) => differs("selection and carry", "seating", trace[0]?.value, expected) ?? pass,
  calibrations: [
    {
      name: "counts a departed singer",
      history: { fixed: "third leaves" },
      law: "seating",
      corrupt: (trace) =>
        trace.map(({ checkpoint, value }) => {
          const row = structuredClone(value as ReturnType<typeof model>);
          row.singers[1]!.voice = 0;
          return { checkpoint, value: row };
        }),
    },
  ],
});
