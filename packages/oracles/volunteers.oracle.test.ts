/** A phone can volunteer only for the current song, in a vacancy or its own seat. Deliver a
 * reorder and competing commands in one Solid batch. The network and lobby are controlled. */
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { createRoot, flush } from "solid-js";
import { vi } from "vitest";

import type { SongRef } from "~/lib/library/types";
import { dispatchQueue } from "~/lib/webrtc/queue";
import { queueStore, useQueueHost } from "~/stores/queue-state";
import { apiUser, guest, localUser, selection } from "~/test/players";

// A duet on the TV with one wired mic and one phone. Exercise the real host, access checks,
// dispatcher and session. No router, rendering, library downloads or signaling are needed.
vi.mock("@tanstack/solid-query", () => ({ useQuery: () => ({}) }));
vi.mock("~/lib/queries", () => ({
  lobbyQueryOptions: () => ({}),
  queryDataOr: () => ({ users: [apiUser("host"), apiUser("pat"), apiUser("lee")] }),
}));
vi.mock("~/lib/i18n", () => ({ t: (key: string) => key }));
vi.mock("~/lib/remote", () => ({
  OK: { ok: true },
  NOT_ALLOWED: { ok: false },
  STALE: { ok: false },
  UNAVAILABLE: { ok: false },
}));
vi.mock("~/lib/phone-mic", () => ({ phoneMics: { isConnected: () => true } }));
vi.mock("~/stores/library", () => ({
  libraryStore: {
    resolve: (ref: SongRef) => ({ ref, local: { ...ref, audioUrl: "/test/audio", voiceCount: 2 } }),
    playable: () => true,
  },
}));
vi.mock("~/stores/songs", () => ({ songsStore: {} }));
vi.mock("~/stores/settings", () => ({
  settingsStore: { microphones: () => [selection(guest).microphone, { kind: "phone", color: "red" }] },
}));
vi.mock("~/stores/lobby", () => ({
  lobbyStore: {
    lobby: () => ({ lobby: { id: "room" } }),
    localPlayersInLobby: () => [localUser("room")],
    remoteControlIds: () => ["host"],
  },
}));

const actions = ["join", "leave", "change part"] as const;
const cases = [false, true].flatMap((reorder) =>
  [false, true].flatMap((occupied) => actions.map((action) => ({ reorder, occupied, action }))),
);
type History = (typeof cases)[number];

// Pat takes the phone. Lee can only take the wired mic if it is free. Neither Lee's
// withdrawal attempt before joining nor a stale signup may remove Pat or the local singer.
function model({ occupied, action }: History) {
  const pat = action === "leave" ? null : ["pat", action === "change part" ? 0 : 1];
  const wired = occupied ? ["room", 0] : ["lee", 0];
  return {
    accepted: [false, true, false, !occupied, true],
    next: [wired, pat],
    other: [occupied ? ["room", 0] : null, null],
  };
}

function run({ reorder, occupied, action }: History) {
  const dispose = createRoot((dispose) => {
    useQueueHost(() => true);
    return dispose;
  });
  try {
    queueStore.remember(occupied ? [{ id: "local:room", kind: "wired" }] : []);
    queueStore.begin(
      "Duets",
      ["A", "B"].map((title) => ({ source: "local", hash: title, txtPath: `/${title}.txt`, title, artist: "Test" })),
      "/sing",
    );
    flush();
    const [first, second] = queueStore.state().upcoming;
    if (reorder) dispatchQueue("host", { type: "move", id: second!.id, by: -1 });
    const next = reorder ? second! : first!;
    const other = reorder ? first! : second!;
    const volunteer = (user: string, id: string, sing: boolean, voice: number) =>
      dispatchQueue(user, { type: "volunteer", id, sing, voice }).ok;
    const accepted = [
      volunteer("lee", other.id, true, 0),
      volunteer("pat", next.id, true, 1),
      volunteer("lee", next.id, false, 0),
      volunteer("lee", next.id, true, 0),
      volunteer("pat", next.id, action !== "leave", action === "change part" ? 0 : 1),
    ];
    flush();
    const rows = queueStore.state().upcoming.map((item) => {
      const { singers } = queueStore.lineupFor(item);
      return [0, 1].map((i) => (singers[i] ? [singers[i].player.id, singers[i].voice] : null));
    });
    return { accepted, next: rows[0], other: rows[1] };
  } finally {
    dispose();
    flush();
  }
}

oracleProperty({
  id: "queue-volunteers",
  owns: ["apps/game/src/lib/webrtc/queue.ts#dispatchQueue", "apps/game/src/lib/queue/session.ts#createQueueSession"],
  law: {
    statement:
      "Apply every volunteer command to the live next song without displacing another singer, even before a refresh.",
    authority: "dispatchQueue's stale command contract and the guest ownership tests in webrtc/queue.test.ts.",
    limits:
      "Two playable duets, two connected phones, one wired spot and one phone spot. No real transport or TV navigation.",
  },
  histories: cases,
  label: ({ reorder, occupied, action }) =>
    `${reorder ? "moved" : "unchanged"}, ${occupied ? "occupied" : "free"}: ${action}`,
  model,
  driver(history, observe) {
    observe("commands and seats", run(history));
  },
  check: (_, trace, expected) => differs("commands and seats", "volunteers", trace[0]?.value, expected) ?? pass,
  calibrations: [
    {
      name: "accepts signup for former head",
      history: { enumerated: 6 },
      law: "volunteers",
      corrupt: (trace) =>
        trace.map(({ checkpoint, value }) => {
          const result = structuredClone(value as ReturnType<typeof model>);
          result.accepted[0] = true;
          return { checkpoint, value: result };
        }),
    },
  ],
});
