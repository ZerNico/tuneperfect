import { useQuery } from "@tanstack/solid-query";
import { useNavigate } from "@tanstack/solid-router";
import { requestModeSchema } from "@tuneperfect/webrtc/contracts/game";
import { createMemo, Show } from "solid-js";
import * as v from "valibot";
import IconRefreshCw from "~icons/ph/arrows-clockwise-bold";
import IconClub from "~icons/ph/flag-banner-fill";
import IconQueue from "~icons/ph/queue-fill";

import JoinPanel from "~/components/join-panel";
import KeyHints from "~/components/key-hints";
import Layout from "~/components/layout";
import { choose } from "~/components/playlists/dialog";
import TitleBar from "~/components/title-bar";
import Avatar from "~/components/ui/avatar";
import CardGrid, { type GridCard } from "~/components/ui/card-grid";
import { t } from "~/lib/i18n";
import { availableClubsQueryOptions, lobbyQueryOptions, queryDataOr } from "~/lib/queries";
import { lobbyStore } from "~/stores/lobby";

export default function LobbyScreen() {
  const navigate = useNavigate();
  const onBack = () => navigate({ to: "/home" });

  const lobbyQuery = useQuery(() => lobbyQueryOptions());
  const availableClubsQuery = useQuery(() => availableClubsQueryOptions());
  // Online users and clubs show up once they're there: local players stay usable while the API is slow or down.
  const lobbyData = () => queryDataOr(lobbyQuery, null);
  const clubs = () => queryDataOr(availableClubsQuery, []);

  const chooseRequests = async () => {
    const mode = await choose({
      title: t("lobby.songRequests"),
      description: t("lobby.requestHint"),
      selected: lobbyStore.requestMode(),
      items: requestModeSchema.options.map((id) => ({ id, label: t(`lobby.requests.${id}`) })),
    });
    if (v.is(requestModeSchema, mode)) lobbyStore.setRequestMode(mode);
  };

  const recreateLobby = () => {
    lobbyStore.clearLobby();
    void navigate({ to: "/create-lobby" });
  };

  const cards = createMemo((): GridCard[] => {
    const cards: GridCard[] = [];

    for (const user of lobbyData()?.users ?? []) {
      cards.push({
        id: `online-${user.id}`,
        label: user.username ?? t("lobby.unknownPlayer"),
        subtitle: lobbyStore.remoteControlIds().includes(user.id) ? t("lobby.remoteControl") : t("lobby.online"),
        visual: <Avatar user={user} class="size-[6cqw] text-[2.5cqw]" />,
        accent: "yellow",
        action: () => navigate({ to: "/lobby/$id", params: { id: user.id } }),
      });
    }

    for (const player of lobbyStore.localPlayersInLobby()) {
      cards.push({
        id: `local-${player.id}`,
        label: player.username,
        subtitle: t("lobby.local"),
        visual: <Avatar user={player} class="size-[6cqw] text-[2.5cqw]" />,
        accent: "orange",
        action: () => navigate({ to: "/lobby/local/$id", params: { id: player.id } }),
      });
    }

    cards.push({
      id: "add",
      label: t("lobby.addLocalPlayer"),
      add: true,
      action: () => navigate({ to: "/lobby/add-local-player" }),
    });

    if (clubs().length > 0) {
      cards.push({
        id: "club",
        label: lobbyData()?.selectedClub?.name ?? t("lobby.noClub"),
        subtitle: t("lobby.club"),
        visual: <IconClub />,
        action: () => navigate({ to: "/lobby/select-club" }),
      });
    }

    if (lobbyStore.lobby()) {
      cards.push({
        id: "song-requests",
        label: t("lobby.songRequests"),
        subtitle: t(`lobby.requests.${lobbyStore.requestMode()}`),
        visual: <IconQueue />,
        action: chooseRequests,
      });
      cards.push({
        id: "recreate",
        label: t("lobby.recreateLobby"),
        visual: <IconRefreshCw />,
        action: recreateLobby,
      });
    }

    return cards;
  });

  return (
    <Layout
      intent="secondary"
      header={
        <div class="flex items-center justify-between gap-4">
          <TitleBar title={t("lobby.title")} onBack={onBack} />
          <Show when={lobbyStore.lobby() && lobbyQuery.isError}>
            <output class="text-lg font-bold text-white/75">{t("lobby.playersUpdateFailed")}</output>
          </Show>
        </div>
      }
      footer={<KeyHints hints={["back", "navigate", "confirm"]} />}
    >
      <div class="flex h-full min-h-0 items-center gap-[3cqw]">
        <div class="flex h-full min-w-0 grow items-center">
          <CardGrid cards={cards()} onBack={onBack} columns={4} gradient="gradient-lobby" />
        </div>
        <Show when={lobbyStore.lobby()}>
          {(lobby) => <JoinPanel code={lobby().lobby.id} vertical class="w-[22cqw] shrink-0" />}
        </Show>
      </div>
    </Layout>
  );
}
