import { beforeEach, expect, it, vi } from "vitest";

type Signal = { type: string; from: string; sdp?: string; session?: string };

const sent = vi.fn(async (_input: unknown) => {});
const opened: { state: (state: RTCPeerConnectionState) => void }[] = [];
let push: (signal: Signal) => void;

vi.mock("~/lib/orpc", () => ({
  orpcClient: {
    signaling: {
      sendSignal: (input: unknown) => sent(input),
      subscribeAsHost: async function* (_input: unknown, { signal }: { signal: AbortSignal }) {
        const waiting: Signal[] = [];
        let wake = () => {};
        push = (next) => {
          waiting.push(next);
          wake();
        };
        signal.addEventListener("abort", () => wake());
        while (!signal.aborted) {
          const next = waiting.shift();
          if (next) yield next;
          else await new Promise<void>((resolve) => (wake = resolve));
        }
      },
    },
  },
}));
vi.mock("~/lib/phone-mic", () => ({ phoneMics: { setConnectedSource: () => {} } }));
vi.mock("~/lib/webrtc/ice-servers", () => ({
  getIceServers: Object.assign(async () => [], { invalidate: () => {} }),
}));
vi.mock("./lobby", () => ({ lobbyStore: { lobby: () => ({ lobby: { id: "ABCDEFGH" } }) } }));
vi.mock("./queue-state", () => ({ useQueueHost: () => {} }));
vi.mock("~/lib/webrtc/host-connection", () => ({
  createHostConnection: (
    _userId: string,
    session: string,
    _servers: unknown,
    callbacks: { onConnectionStateChange: (state: RTCPeerConnectionState) => void },
  ) => {
    opened.push({ state: callbacks.onConnectionStateChange });
    return { session, createAnswer: async () => "answer", addIceCandidate: async () => {}, close: () => {} };
  },
}));

const { setReportSink } = await import("~/lib/report");
const { webrtcStore } = await import("./webrtc");

const settled = () => new Promise((resolve) => setTimeout(resolve, 5));
const offer = async (session: string) => {
  push({ type: "offer", from: "anna", sdp: "offer", session });
  await settled();
  return opened.at(-1)!;
};

let counted: string[];
beforeEach(async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  webrtcStore.stopSignaling();
  counted = [];
  setReportSink({ count: (key) => counted.push(key.join(" ")) });
  void webrtcStore.startSignaling();
  await settled();
  // Gets through once, so no test starts with the failures of the one before.
  (await offer("before")).state("connected");
  counted = [];
});

it("counts a phone that gets through once, however often it drops out", async () => {
  const phone = await offer("one");
  phone.state("connected");
  phone.state("disconnected");
  phone.state("connected");
  expect(counted).toEqual(["phones.connect worked"]);
});

it("counts the failures of a phone that keeps trying only once", async () => {
  (await offer("one")).state("failed");
  await offer("two");
  // The phone gave up waiting and starts over.
  await offer("three");
  expect(counted).toEqual(["phones.connect failed"]);
  (await offer("four")).state("connected");
  expect(counted).toEqual(["phones.connect failed", "phones.connect worked"]);
});

it("counts a phone that never got its answer", async () => {
  sent.mockRejectedValueOnce(new Error("The API is down"));
  await offer("one");
  expect(counted).toEqual(["phones.connect failed"]);
});

it("doesn't count a connection that ends after it worked", async () => {
  const phone = await offer("one");
  phone.state("connected");
  phone.state("failed");
  await offer("two");
  expect(counted).toEqual(["phones.connect worked"]);
});
