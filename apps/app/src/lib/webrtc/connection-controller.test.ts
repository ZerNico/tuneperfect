import { WEBRTC_CONFIG } from "@tuneperfect/webrtc/utils";
import { afterEach, expect, it, vi } from "vitest";

import { stream } from "~/test/stream";

import { type ConnectionOptions, createConnectionController } from "./connection-controller";
import type { GuestConnectionCallbacks } from "./guest-connection";

const { connectionTimeout, reconnect } = WEBRTC_CONFIG;
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function peer(callbacks: GuestConnectionCallbacks) {
  const pc = { connectionState: "new" as RTCPeerConnectionState };
  return {
    callbacks,
    change(status: RTCPeerConnectionState) {
      pc.connectionState = status;
      callbacks.onConnectionStateChange(status);
    },
    pc: pc as RTCPeerConnection,
    gameRpcChannel: {} as RTCDataChannel,
    gameControlChannel: {} as RTCDataChannel,
    gameMicChannel: {} as RTCDataChannel,
    createOffer: vi.fn(async () => "offer"),
    setAnswer: vi.fn(async () => {}),
    addIceCandidate: vi.fn(async () => {}),
    setIceServers: vi.fn(),
    close: vi.fn(callbacks.onChannelClose), // even a synchronous close must not trigger another reconnect
  };
}

function setup() {
  vi.useFakeTimers();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const signals = stream<Parameters<ConnectionOptions["send"]>[0]>();
  const send = vi.fn<ConnectionOptions["send"]>().mockResolvedValue(undefined);
  const iceServers = Object.assign(
    vi.fn(async (): Promise<RTCIceServer[]> => []),
    { invalidate: vi.fn() },
  );
  const visible = vi.fn(() => true);
  const onTrouble = vi.fn();
  const onChange = vi.fn();
  const peers: ReturnType<typeof peer>[] = [];
  const controller = createConnectionController({
    createPeer: (_, callbacks) => {
      const next = peer(callbacks);
      peers.push(next);
      return next;
    },
    iceServers,
    send,
    subscribe: signals.open,
    onChange,
    visible,
    onTrouble,
  });
  const connect = async () => {
    controller.startConnection("alice");
    await tick();
    return peers.at(-1)!;
  };
  const answer = async (session?: string) => {
    signals.push({ type: "answer", from: "game", to: "alice", sdp: "answer", session });
    await tick();
  };
  return { controller, peers, signals, send, iceServers, visible, onTrouble, onChange, connect, answer };
}

it.each([true, false])("waits for both the peer and channel (channel first: %s)", async (channelFirst) => {
  const { controller, connect, send, signals, onChange } = setup();
  const first = await connect();
  controller.startConnection("alice");
  expect(send).toHaveBeenCalledTimes(1);
  if (channelFirst) first.callbacks.onChannelOpen();
  else first.change("connected");
  expect(controller.view().status).toBe("connecting");
  if (channelFirst) first.change("connected");
  else first.callbacks.onChannelOpen();
  await tick(connectionTimeout);
  expect(controller.view()).toMatchObject({ status: "connected", channelsReady: true });
  expect(onChange).toHaveBeenLastCalledWith(controller.view());
  controller.stopConnection();
  expect(send.mock.calls[1]?.[0]).toMatchObject({ type: "goodbye", session: send.mock.calls[0]?.[0].session });
  expect(signals.opened[0]?.aborted).toBe(true);
  expect(first.close).toHaveBeenCalledTimes(1);
  expect(controller.view()).toMatchObject({ status: "idle", connection: null, channelsReady: false });
});

it("discards old sessions and prevents late offers and candidates after a lobby change", async () => {
  const { controller, connect, answer, peers, send } = setup();
  const first = await connect();
  const original = send.mock.calls[0]![0].session;
  const late = Promise.withResolvers<string>();
  first.createOffer.mockReturnValueOnce(late.promise);
  await answer(original);
  first.change("disconnected");
  await tick(reconnect.disconnectedGrace);
  controller.stopConnection();
  controller.startConnection("bob");
  await tick();
  first.callbacks.onIceCandidate("old");
  first.change("failed");
  late.resolve("old offer");
  await answer(original);
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[1]?.[0].from).toBe("bob");
  expect(peers[1]!.setAnswer).not.toHaveBeenCalled();
  expect(controller.view().connection).toBe(peers[1]);
});

it("reopens signaling and restarts ICE on the same connection after a network change", async () => {
  const { controller, connect, signals, answer, send, peers } = setup();
  const first = await connect();
  const session = send.mock.calls[0]![0].session;
  await answer(session);
  first.change("connected");
  first.callbacks.onChannelOpen();
  signals.end();
  await tick();
  first.change("disconnected");
  controller.resume();
  await tick(reconnect.disconnectedGrace);
  expect(peers).toHaveLength(1);
  expect(signals.open).toHaveBeenCalledTimes(2);
  expect(first.createOffer).toHaveBeenLastCalledWith({ iceRestart: true });
  expect(send.mock.calls[1]?.[0].session).toBe(session);
  first.change("connected");
  await tick(connectionTimeout);
  expect(controller.view().status).toBe("connected");
});

it("gives legacy games time to recover, then reconnects instead of restarting ICE", async () => {
  const { controller, connect, answer, peers } = setup();
  const first = await connect();
  await answer();
  first.change("connected");
  first.callbacks.onChannelOpen();
  first.change("disconnected");
  await tick(connectionTimeout);
  expect(first.createOffer).toHaveBeenCalledTimes(1);
  expect(first.close).toHaveBeenCalledOnce();
  await tick(reconnect.initialDelay);
  expect(peers).toHaveLength(2);
  expect(controller.view().reconnectAttempts).toBe(1);
});

it("pauses a scheduled heartbeat retry while hidden and starts fresh on wake", async () => {
  const { controller, connect, visible, peers, iceServers } = setup();
  const first = await connect();
  first.change("connected");
  first.callbacks.onChannelOpen();
  controller.reportConnectionLost();
  visible.mockReturnValue(false);
  await tick(reconnect.maxDelay);
  expect(peers).toHaveLength(1);
  expect(iceServers.invalidate).toHaveBeenCalledOnce();
  visible.mockReturnValue(true);
  controller.resume();
  await tick();
  expect(peers).toHaveLength(2);
  expect(controller.view()).toMatchObject({ status: "connecting", reconnectAttempts: 0 });
});

it("backs off unanswered offers, warns once, and stops until an explicit retry", async () => {
  const { controller, connect, onTrouble, peers } = setup();
  await connect();
  await vi.runAllTimersAsync();
  expect(peers).toHaveLength(reconnect.maxAttempts + 1);
  expect(onTrouble).toHaveBeenCalledOnce();
  expect(controller.view()).toMatchObject({ status: "failed", error: "Connection timed out" });
  controller.retryConnection();
  await tick();
  expect(controller.view()).toMatchObject({ status: "connecting", reconnectAttempts: 0 });
});
