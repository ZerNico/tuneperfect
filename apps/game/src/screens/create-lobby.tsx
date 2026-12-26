import { ORPCError } from "@orpc/client";
import { useMutation, useQueryClient } from "@tanstack/solid-query";
import { useNavigate } from "@tanstack/solid-router";
import { differenceInDays } from "date-fns";
import { createMemo, Match, Switch, onSettled } from "solid-js";

import KeyHints from "~/components/key-hints";
import Layout from "~/components/layout";
import LoadingPanel from "~/components/loading-panel";
import type { MenuItem } from "~/components/menu";
import Menu from "~/components/menu";
import { t } from "~/lib/i18n";
import { client } from "~/lib/orpc";
import { report } from "~/lib/report";
import { lobbyStore } from "~/stores/lobby";
import { settingsStore } from "~/stores/settings";

export default function IndexScreen() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  // Set when the screen is left: a lobby check or creation that finishes afterwards must not navigate.
  let left = false;
  const goToLoading = () => {
    if (!left) void navigate({ to: "/loading", search: { redirect: "/home" } });
  };

  const createLobbyMutation = useMutation(() =>
    client.lobby.createLobby.mutationOptions({
      // Fails fast without connectivity (the menu offers to play offline) instead of waiting paused.
      networkMode: "always",
      onSuccess: (data) => {
        // Keep the lobby even when the screen was left: it's the player's, and the home screen shows it.
        lobbyStore.setLobby({ token: data.token, lobby: { id: data.lobbyId }, createdAt: Date.now() });
        goToLoading();
      },
    }),
  );

  // A failure shows as the error state; the returned promise is safe to ignore.
  const createLobby = () => void createLobbyMutation.mutate({});

  const checkLobby = async () => {
    if (settingsStore.general().forceOfflineMode) {
      lobbyStore.clearLobby();
      goToLoading();
      return;
    }

    const currentLobby = lobbyStore.lobby();
    if (!currentLobby) {
      createLobby();
      return;
    }

    const isLobbyOlderThanOneDay = differenceInDays(Date.now(), currentLobby.createdAt) >= 1;
    if (isLobbyOlderThanOneDay) {
      lobbyStore.clearLobby();
      createLobby();
      return;
    }

    try {
      await queryClient.fetchQuery({ ...client.lobby.currentLobby.queryOptions(), networkMode: "always" });
      goToLoading();
    } catch (error) {
      if (left) return;
      // Only a lobby the API turned down (expired, deleted) is gone. A server that's down or unreachable keeps it:
      // scores are saved locally meanwhile, and the lobby works again once the API is back.
      if (error instanceof ORPCError && error.status >= 400 && error.status < 500) {
        lobbyStore.clearLobby();
        createLobby();
        return;
      }
      console.warn("Couldn't check the lobby, keeping it:", error);
      report("lobby.check", error);
      goToLoading();
    }
  };

  onSettled(() => {
    void checkLobby();
    return () => {
      left = true;
    };
  });

  const menuItems = createMemo((): MenuItem[] => [
    {
      type: "button",
      label: t("createLobby.retry"),
      action: createLobby,
    },
    {
      type: "button",
      label: t("createLobby.playOffline"),
      action: goToLoading,
    },
  ]);

  return (
    <Layout intent="primary" footer={<KeyHints hints={["navigate", "confirm"]} />}>
      <Switch>
        <Match when={createLobbyMutation.isPending}>
          <div class="flex grow items-center justify-center">
            <LoadingPanel title={t("lobby.title")} progress={null} detail={t("createLobby.creating")} />
          </div>
        </Match>
        <Match when={createLobbyMutation.isError}>
          <div class="flex w-full grow flex-col justify-center">
            <h1 class="mb-[10cqh] text-center text-5xl font-bold">{t("createLobby.failed")}</h1>
            <Menu items={menuItems()} gradient="gradient-settings" class="h-min grow-0" />
          </div>
        </Match>
      </Switch>
    </Layout>
  );
}
