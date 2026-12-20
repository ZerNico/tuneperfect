/** A failed ICE restart belongs to one outage. A recovered peer must not be closed by late
 * work, even during a second outage. This tests the phone controller, not browser ICE or the API. */
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { vi } from "vitest";

import { setupConnection, tick } from "../../apps/app/src/test/connection";

const stages = ["subscribe", "offer", "send", "servers"] as const;
const outcomes = ["still down", "recovered", "lost again", "stopped"] as const;
const histories = stages.flatMap((stage) => outcomes.map((outcome) => ({ stage, outcome })));
type History = (typeof histories)[number];

// A fresh attempt after backoff only belongs to the uninterrupted outage. A second loss
// gets its own grace period, which is longer than the old restart's retry delay.
function model({ stage, outcome }: History) {
  // Server lookup supplies a usable result, the other three operations reject.
  const retry = outcome === "still down" && stage !== "servers";
  const stopped = outcome === "stopped";
  const status = stopped ? "idle" : outcome === "recovered" ? "connected" : "reconnecting";
  return {
    early: false,
    started: true,
    status,
    original: !retry && !stopped,
    ready: !retry && !stopped,
    restartOffers: stage === "subscribe" || (stage === "servers" && outcome !== "still down") ? 0 : 1,
    closed: retry || stopped ? 1 : 0,
    invalidations: retry ? 1 : 0,
    peersBeforeRetry: 1,
    peersAfterRetry: retry ? 2 : 1,
  };
}

async function run({ stage, outcome }: History) {
  const { controller, connect, answer, send, signals, iceServers, peers } = setupConnection();
  const pending = Promise.withResolvers<void>();
  let started = false;
  const hold = async (): Promise<never> => {
    started = true;
    await pending.promise;
    throw new Error("late restart failure");
  };
  try {
    const peer = await connect();
    await answer(send.mock.calls[0]![0].session);
    peer.change("connected");
    peer.callbacks.onChannelOpen();
    if (stage === "subscribe") {
      signals.end();
      await tick();
      signals.open.mockImplementationOnce(hold);
    } else if (stage === "servers") {
      iceServers.mockImplementationOnce(async () => {
        started = true;
        await pending.promise;
        return [];
      });
    } else if (stage === "offer") peer.createOffer.mockImplementationOnce(hold);
    else send.mockImplementationOnce(hold);

    peer.change("disconnected");
    await tick(3_999);
    const early = started;
    await tick(1);
    if (outcome === "recovered" || outcome === "lost again") peer.change("connected");
    if (outcome === "lost again") peer.change("disconnected");
    if (outcome === "stopped") controller.stopConnection();
    const startedOnTime = started;
    pending.resolve();
    await tick();
    const view = controller.view();
    await tick(1_999);
    const peersBeforeRetry = peers.length;
    await tick(1);
    return {
      early,
      started: startedOnTime,
      status: view.status,
      ready: view.channelsReady,
      restartOffers: peer.createOffer.mock.calls.filter(([options]) => options?.iceRestart).length,
      original: view.connection === peer,
      closed: peer.close.mock.calls.length,
      invalidations: iceServers.invalidate.mock.calls.length,
      peersBeforeRetry,
      peersAfterRetry: peers.length,
    };
  } finally {
    controller.stopConnection();
  }
}

oracleProperty({
  id: "ice-restart-lifetime",
  owns: ["apps/app/src/lib/webrtc/connection-controller.ts#createConnectionController"],
  law: {
    statement: "A restart failure may replace the peer only if its original outage is still ongoing.",
    authority:
      "The controller's in-place recovery contract and the shared WebRTC configuration: 4 s grace, 2 s first retry.",
    limits:
      "One connected, session-aware peer on a visible phone. Controlled promise failures and timers, no real signaling, browser negotiation or legacy hosts.",
  },
  histories,
  label: ({ stage, outcome }) => `${stage}: ${outcome}`,
  model,
  async driver(history, observe) {
    vi.useFakeTimers();
    const warnings = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      observe("after retry delay", await run(history));
    } finally {
      warnings.mockRestore();
      vi.useRealTimers();
    }
  },
  check: (_, trace, expected) => differs("after retry delay", "recovery", trace[0]?.value, expected) ?? pass,
  calibrations: [
    {
      name: "replaces a recovered peer",
      history: { enumerated: 1 },
      law: "recovery",
      corrupt: (trace) =>
        trace.map(({ checkpoint, value }) => ({
          checkpoint,
          value: { ...(value as ReturnType<typeof model>), peersAfterRetry: 2 },
        })),
    },
  ],
});
