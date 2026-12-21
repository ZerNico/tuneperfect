import { WEBRTC_CONFIG } from "@tuneperfect/webrtc/utils";
import { afterEach, expect, it, vi } from "vitest";

import { setupConnection, tick } from "../../test/connection";

const { connectionTimeout, reconnect } = WEBRTC_CONFIG;
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function setup() {
  vi.useFakeTimers();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  return setupConnection();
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

it("ignores a late restart failure after the same peer recovers", async () => {
  const { controller, connect, answer, send, peers } = setup();
  const first = await connect();
  await answer(send.mock.calls[0]![0].session);
  first.change("connected");
  first.callbacks.onChannelOpen();
  const restart = Promise.withResolvers<void>();
  send.mockReturnValueOnce(restart.promise);
  first.change("disconnected");
  await tick(reconnect.disconnectedGrace);
  expect(send).toHaveBeenCalledTimes(2);
  first.change("connected");
  restart.reject(new Error("Signaling went offline"));
  await tick(connectionTimeout);
  expect(controller.view().status).toBe("connected");
  expect(peers).toHaveLength(1);
  expect(first.close).not.toHaveBeenCalled();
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
