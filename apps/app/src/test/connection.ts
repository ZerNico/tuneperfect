import { vi } from "vitest";

import { type ConnectionOptions, createConnectionController } from "../lib/webrtc/connection-controller";
import type { GuestConnection, GuestConnectionCallbacks } from "../lib/webrtc/guest-connection";
import { stream } from "./stream";

export const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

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
    createOffer: vi.fn<GuestConnection["createOffer"]>(async () => "offer"),
    setAnswer: vi.fn(async () => {}),
    addIceCandidate: vi.fn(async () => {}),
    setIceServers: vi.fn(),
    close: vi.fn(callbacks.onChannelClose), // even a synchronous close must not trigger another reconnect
  };
}

export function setupConnection() {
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
