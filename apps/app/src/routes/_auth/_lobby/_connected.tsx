import { createFileRoute } from "@tanstack/solid-router";
import { WEBRTC_CONFIG } from "@tuneperfect/webrtc/utils";
import { TimeoutError, until } from "solid-js";

import { ConnectionErrorUI, ConnectionPendingUI } from "~/components/connection-state";
import ConnectedLayout from "~/screens/_auth/_lobby/_connected";
import { connectionStore } from "~/stores/connection";

async function waitForChannelsReady() {
  const status = await until(
    () => {
      const status = connectionStore.status();
      return (status === "connected" || status === "failed") && status;
    },
    { timeout: WEBRTC_CONFIG.connectionTimeout + 5000 },
  ).catch((error: unknown) => {
    throw error instanceof TimeoutError ? new Error("Connection timeout") : error;
  });
  if (status === "failed") throw new Error(connectionStore.error() ?? "Connection failed");
}

export const Route = createFileRoute("/_auth/_lobby/_connected")({
  beforeLoad: async () => {
    await waitForChannelsReady();
  },
  pendingComponent: ConnectionPendingUI,
  errorComponent: ConnectionErrorUI,
  component: ConnectedLayout,
});
