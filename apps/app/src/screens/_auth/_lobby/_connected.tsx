import { Outlet } from "@tanstack/solid-router";
import { type Accessor, createEffect, createMemo, createSignal, Show } from "solid-js";
import IconCircleNotch from "~icons/ph/circle-notch-bold";

import {
  ConnectionErrorUI,
  ConnectionOverlay,
  ConnectionPendingUI,
  ConnectionState,
} from "~/components/connection-state";
import { GameClientProvider, useGameConnection } from "~/contexts/game-client";
import { t } from "~/lib/i18n";
import { connectionStore } from "~/stores/connection";

const OVERLAY_DELAY = 1_500;
const TROUBLE_DELAY = 10_000;

/** True once `when` has been true for `delay` ms in a row; false again as soon as it isn't. */
function createDelayed(when: Accessor<boolean>, delay: number) {
  const [delayed, setDelayed] = createSignal(false);
  createEffect(when, (on) => {
    if (!on) {
      setDelayed(false);
      return;
    }
    const timer = setTimeout(() => setDelayed(true), delay);
    return () => clearTimeout(timer);
  });
  return delayed;
}

export default function ConnectedLayout() {
  const gameClient = useGameConnection();

  const isReconnecting = createMemo(() => connectionStore.status() === "reconnecting");
  // A dropout often recovers within a moment (most of all when coming back to the tab), so the
  // overlay waits a little before covering the page, and longer before calling it trouble.
  const showOverlay = createDelayed(isReconnecting, OVERLAY_DELAY);
  const showTrouble = createDelayed(isReconnecting, TROUBLE_DELAY);
  const hasFailed = createMemo(() => connectionStore.status() === "failed");

  // Failing clears the connection, so the failed state can't live inside the connected branch.
  return (
    <Show when={!hasFailed()} fallback={<ConnectionErrorUI />}>
      <Show when={gameClient()} fallback={<ConnectionPendingUI />}>
        {(client) => (
          <GameClientProvider client={client()}>
            <Outlet />

            <Show when={showOverlay()}>
              <ConnectionOverlay>
                <ConnectionState icon={IconCircleNotch} spinning title={t("songs.connecting")}>
                  <Show when={showTrouble()}>{t("songs.connectionTrouble")}</Show>
                </ConnectionState>
              </ConnectionOverlay>
            </Show>
          </GameClientProvider>
        )}
      </Show>
    </Show>
  );
}
