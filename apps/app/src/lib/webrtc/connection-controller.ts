import type { Client } from "@tuneperfect/api";
import { WEBRTC_CONFIG } from "@tuneperfect/webrtc/utils";

import type { createGuestConnection, GuestConnection } from "./guest-connection";
import type { getIceServers } from "./ice-servers";

type Signal = Parameters<Client["signaling"]["sendSignal"]>[0]["signal"];
type Timer = ReturnType<typeof setTimeout>;

export interface ConnectionView {
  status: "idle" | "connecting" | "connected" | "reconnecting" | "failed";
  connection: GuestConnection | null;
  channelsReady: boolean;
  reconnectAttempts: number;
  error: string | null;
}

export interface ConnectionOptions {
  createPeer: typeof createGuestConnection;
  iceServers: typeof getIceServers;
  subscribe: (signal: AbortSignal) => Promise<AsyncIterable<Signal>>;
  send: (message: Signal, signal: AbortSignal) => Promise<void>;
  visible: () => boolean;
  onChange: (view: ConnectionView) => void;
  onTrouble: () => void;
}

interface Attempt {
  userId: string;
  /** Echoed by newer games so a late answer from an old attempt can be ignored. */
  session: string;
  abort: AbortController;
  connection: GuestConnection | null;
  channelsReady: boolean;
  connectedOnce: boolean;
  hostCanRestartIce: boolean;
  listening: boolean;
  retries: number;
  timeout?: Timer;
  disconnectedTimer?: Timer;
}

type State =
  | { phase: "idle" }
  | { phase: "waiting"; userId: string; retries: number; error: string; timer?: Timer }
  | { phase: "failed"; userId: string; retries: number; error: string }
  | { phase: "connecting" | "connected" | "reconnecting"; attempt: Attempt };

/** A peer can recover in place (reconnecting) or be gone while a retry waits (waiting).
 * Only the latter should start a new peer on wake. The phone UI shows both as reconnecting. */
export function createConnectionController(options: ConnectionOptions) {
  const { connectionTimeout, reconnect } = WEBRTC_CONFIG;
  let state: State = { phase: "idle" };
  const user = () => ("attempt" in state ? state.attempt.userId : state.phase === "idle" ? null : state.userId);

  function view(): ConnectionView {
    const active = "attempt" in state ? state.attempt : null;
    return {
      status: state.phase === "waiting" ? "reconnecting" : state.phase,
      connection: active?.connection ?? null,
      channelsReady: active?.channelsReady ?? false,
      reconnectAttempts: "retries" in state ? state.retries : (active?.retries ?? 0),
      error: "error" in state ? state.error : null,
    };
  }

  function transition(next: State) {
    const previous = state;
    state = next;
    if (previous.phase === "waiting") clearTimeout(previous.timer);
    if ("attempt" in previous && (!("attempt" in next) || previous.attempt !== next.attempt)) {
      const old = previous.attempt;
      clearTimeout(old.timeout);
      clearTimeout(old.disconnectedTimer);
      old.abort.abort();
      old.connection?.close();
    }
    options.onChange(view());
  }

  function fail(current: Attempt, error: string) {
    if (current.abort.signal.aborted) return;
    const { userId, retries } = current;
    console.warn(`[WebRTC] Connection attempt failed: ${error}`);
    options.iceServers.invalidate();
    if (retries >= reconnect.maxAttempts) {
      transition({ phase: "failed", userId, retries, error });
      return;
    }
    const waiting: State = { phase: "waiting", userId, retries, error };
    transition(waiting);
    if (!options.visible()) return;
    if (retries === reconnect.maxAttemptsBeforeToast) options.onTrouble();
    const delay = Math.min(reconnect.initialDelay * 2 ** retries, reconnect.maxDelay);
    waiting.timer = setTimeout(() => {
      // The phone may have gone to sleep during the backoff. Resume will start over.
      if (state === waiting && options.visible()) void connect(userId, retries + 1);
    }, delay);
  }

  function startTimeout(current: Attempt, reason: string) {
    clearTimeout(current.timeout);
    current.timeout = setTimeout(() => fail(current, reason), connectionTimeout);
  }

  function checkReady(current: Attempt) {
    if (current.abort.signal.aborted) return;
    if (current.connection?.pc.connectionState !== "connected" || !current.channelsReady) {
      options.onChange(view());
      return;
    }
    clearTimeout(current.timeout);
    clearTimeout(current.disconnectedTimer);
    current.connectedOnce = true;
    current.retries = 0;
    transition({ phase: "connected", attempt: current });
  }

  async function listen(current: Attempt, stream: AsyncIterable<Signal>) {
    current.listening = true;
    try {
      for await (const signal of stream) {
        if (current.abort.signal.aborted || !current.connection) return;
        if (signal.session !== undefined && signal.session !== current.session) continue;
        if (signal.type === "answer") {
          if (signal.session === current.session) current.hostCanRestartIce = true;
          await current.connection.setAnswer(signal.sdp);
        } else if (signal.type === "ice-candidate") {
          await current.connection.addIceCandidate(signal.candidate);
        } else if (signal.type === "goodbye") {
          transition({
            phase: "failed",
            userId: current.userId,
            retries: current.retries,
            error: signal.reason ?? "Connection closed",
          });
          return;
        }
      }
      if (!current.connectedOnce) fail(current, "Signaling ended");
    } catch (error) {
      // The API can restart while the peer is healthy. An ICE restart reopens the stream if needed.
      if (!current.connectedOnce) fail(current, error instanceof Error ? error.message : "Signaling failed");
    } finally {
      current.listening = false;
    }
  }

  async function offer(current: Attempt, restart: boolean) {
    const {
      connection,
      session,
      userId,
      abort: { signal },
    } = current;
    if (!connection) return;
    const sdp = await connection.createOffer({ iceRestart: restart });
    if (!signal.aborted) await options.send({ type: "offer", sdp, from: userId, session }, signal);
  }

  async function restartIce(current: Attempt) {
    const { signal } = current.abort;
    if (signal.aborted || !current.connection) return;
    // Older games answer a second offer with a brand-new connection, which this one can't use.
    if (!current.hostCanRestartIce) return fail(current, "Connection lost");
    // The same peer can recover and disconnect again while this restart is in flight.
    // Only the outage that started it may act on its result.
    const outage = state;
    try {
      startTimeout(current, "ICE restart timed out");
      if (!current.listening) {
        const stream = await options.subscribe(signal);
        if (signal.aborted) return;
        void listen(current, stream);
      }
      const servers = await options.iceServers();
      if (state !== outage) return;
      current.connection.setIceServers(servers);
      await offer(current, true);
    } catch (error) {
      if (state === outage) fail(current, error instanceof Error ? error.message : "ICE restart failed");
    }
  }

  async function connect(userId: string, retries = 0) {
    const current: Attempt = {
      userId,
      retries,
      session: crypto.randomUUID(),
      abort: new AbortController(),
      connection: null,
      channelsReady: false,
      connectedOnce: false,
      hostCanRestartIce: false,
      listening: false,
    };
    const { signal } = current.abort;
    transition({ phase: retries ? "reconnecting" : "connecting", attempt: current });
    startTimeout(current, "Connection timed out");
    try {
      const servers = await options.iceServers();
      if (signal.aborted) return;
      current.connection = options.createPeer(servers, {
        onIceCandidate: (candidate) => {
          if (signal.aborted) return;
          options
            .send({ type: "ice-candidate", candidate, from: userId, session: current.session }, signal)
            .catch((error: unknown) => {
              if (!signal.aborted) console.error("[WebRTC] Failed to send ICE candidate:", error);
            });
        },
        onConnectionStateChange: (status) => {
          if (signal.aborted) return;
          if (status === "connected") checkReady(current);
          else if (status === "disconnected") {
            transition({ phase: "reconnecting", attempt: current });
            clearTimeout(current.disconnectedTimer);
            current.disconnectedTimer = setTimeout(
              () => void restartIce(current),
              current.hostCanRestartIce ? reconnect.disconnectedGrace : connectionTimeout,
            );
          } else if (status === "failed" || status === "closed") fail(current, `Connection ${status}`);
        },
        onChannelOpen: () => {
          current.channelsReady = true;
          checkReady(current);
        },
        onChannelClose: () => fail(current, "Data channel closed"),
      });
      options.onChange(view());
      // Subscribe before offering, so the first answer cannot be missed.
      const stream = await options.subscribe(signal);
      if (signal.aborted) return;
      await offer(current, false);
      if (!signal.aborted) void listen(current, stream);
    } catch (error) {
      fail(current, error instanceof Error ? error.message : "Connection failed");
    }
  }

  function retryConnection() {
    const userId = user();
    if (userId) void connect(userId);
  }

  return {
    view,
    startConnection: (userId: string) => {
      if (user() !== userId || state.phase === "failed") void connect(userId);
    },
    retryConnection,
    stopConnection: () => {
      if (state.phase === "connected") {
        const { userId, session } = state.attempt;
        options
          .send({ type: "goodbye", from: userId, session, reason: "user_left" }, AbortSignal.timeout(5_000))
          .catch(() => {});
      }
      transition({ phase: "idle" });
    },
    reportConnectionLost: () => {
      if (state.phase === "connected") fail(state.attempt, "Heartbeat timed out");
    },
    resume: () => {
      if (options.visible() && (state.phase === "waiting" || state.phase === "failed")) retryConnection();
    },
  };
}
