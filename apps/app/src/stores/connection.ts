import { createMemo, createRoot, createSignal } from "solid-js";

import { t } from "~/lib/i18n";
import { orpcClient } from "~/lib/orpc";
import { notify } from "~/lib/toast";
import { createConnectionController, type ConnectionView } from "~/lib/webrtc/connection-controller";
import { createGuestConnection } from "~/lib/webrtc/guest-connection";
import { getIceServers } from "~/lib/webrtc/ice-servers";

export type ConnectionStatus = ConnectionView["status"];

function createConnectionStore() {
  const isVisible = () => document.visibilityState === "visible";
  const [visible, setVisible] = createSignal(isVisible(), { ownedWrite: true });
  const controller = createConnectionController({
    createPeer: createGuestConnection,
    iceServers: getIceServers,
    subscribe: (signal) => orpcClient.signaling.subscribeAsGuest(undefined, { signal }),
    send: (message, signal) => orpcClient.signaling.sendSignal({ signal: message }, { signal }),
    visible: isVisible,
    onTrouble: () => notify({ message: t("songs.connectionTrouble"), intent: "warning" }),
    onChange: (view) => setView(view),
  });
  // The controller makes decisions synchronously. Solid only renders the latest snapshot.
  const [view, setView] = createSignal<ConnectionView>(controller.view(), { ownedWrite: true });
  const resume = () => {
    setVisible(isVisible());
    controller.resume();
  };
  document.addEventListener("visibilitychange", resume);
  window.addEventListener("online", resume);
  import.meta.hot?.dispose(() => {
    document.removeEventListener("visibilitychange", resume);
    window.removeEventListener("online", resume);
    controller.stopConnection();
  });

  return {
    connection: createMemo(() => view().connection),
    status: createMemo(() => view().status),
    channelsReady: createMemo(() => view().channelsReady),
    error: createMemo(() => view().error),
    reconnectAttempts: createMemo(() => view().reconnectAttempts),
    visible,
    startConnection: controller.startConnection,
    stopConnection: controller.stopConnection,
    retryConnection: controller.retryConnection,
    reportConnectionLost: controller.reportConnectionLost,
  };
}

export const connectionStore = createRoot(createConnectionStore);
export const { startConnection, stopConnection, retryConnection } = connectionStore;
