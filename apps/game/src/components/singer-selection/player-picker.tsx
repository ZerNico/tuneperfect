import { useQuery } from "@tanstack/solid-query";
import { createMemo, createSignal, Show } from "solid-js";

import JoinPanel from "~/components/join-panel";
import KeyHints from "~/components/key-hints";
import Layout from "~/components/layout";
import Menu, { select, type MenuItem } from "~/components/menu";
import TitleBar from "~/components/title-bar";
import Avatar from "~/components/ui/avatar";
import { t } from "~/lib/i18n";
import { phoneMics } from "~/lib/phone-mic";
import { lobbyQueryOptions } from "~/lib/queries";
import type { Singer } from "~/lib/queue/lineup";
import type { GuestUser, User } from "~/lib/types";
import { type Song, voiceCount } from "~/lib/ultrastar/song";
import { getVoiceName, isDuet } from "~/lib/utils/song";
import { lobbyStore } from "~/stores/lobby";

interface SelectPlayerPopupProps {
  selection: Singer | null;
  /** A phone spot: only lobby members, who sing on their phone. */
  phone: boolean;
  onClose: () => void;
  onSelect: (selection: Singer) => void;
  onRemove: () => void;
  song: Song | null;
}

export function SelectPlayerPopup(props: SelectPlayerPopupProps) {
  // Starts at the current selection's voice.
  const [selectedVoice, setSelectedVoice] = createSignal(() => props.selection?.voice ?? 0);

  const lobbyQuery = useQuery(() => lobbyQueryOptions());

  const handlePlayerSelect = (player: User) => {
    props.onSelect({ player, voice: selectedVoice() });
  };

  const handleBack = () => {
    if (props.selection) {
      props.onSelect({ ...props.selection, voice: selectedVoice() });
    } else {
      props.onClose();
    }
  };

  const users = createMemo(() => {
    const guestUser: GuestUser = {
      id: "guest",
      username: t("common.players.guest"),
      type: "guest",
    };
    // Not waiting for the lobby: its players join the list once it's there (a pending read would suspend).
    const lobbyUsers = lobbyQuery.isPending || lobbyQuery.isLoadingError ? [] : (lobbyQuery.data?.users ?? []);
    if (props.phone) return lobbyUsers;
    return [guestUser, ...lobbyStore.localPlayersInLobby(), ...lobbyUsers];
  });

  const playerMenuItems = createMemo((): MenuItem[] => {
    const items: MenuItem[] = [];

    if (isDuet(props.song)) {
      items.push(
        select({
          label: t("sing.voice"),
          value: () => selectedVoice(),
          onChange: (voice: number) => setSelectedVoice(voice),
          options: props.song ? Array.from({ length: voiceCount(props.song) }, (_, index) => index) : [],
          renderValue: (voice: number | null) => <span>{voice !== null ? getVoiceName(props.song, voice) : "?"}</span>,
        }),
      );
    }

    for (const player of users()) {
      items.push({
        type: "button",
        label: (
          <div class="flex items-center gap-4">
            <Avatar user={player} />
            {player.username}
            <Show when={props.phone && !phoneMics.isConnected(player.id)}>
              <span class="text-sm font-normal opacity-60">{t("select.phoneOffline")}</span>
            </Show>
          </div>
        ),
        action: () => handlePlayerSelect(player),
      });
    }

    if (props.phone && users().length === 0) {
      items.push({
        type: "custom",
        interactive: false,
        render: () => (
          <div class="flex flex-col items-center gap-4 py-3">
            <Show when={lobbyStore.lobby()} fallback={<p>{t("home.phonesNeedLobby")}</p>}>
              {(lobby) => (
                <>
                  <JoinPanel code={lobby().lobby.id} vertical class="w-[14cqw]" />
                  <p class="text-xl font-bold">{t("select.noPhonePlayers")}</p>
                </>
              )}
            </Show>
          </div>
        ),
      });
    }

    // Add remove button if there's a current selection
    if (props.selection) {
      items.push({
        type: "button",
        label: t("settings.remove"),
        action: () => props.onRemove(),
      });
    }

    return items;
  });

  return (
    <Layout
      intent="popup"
      header={<TitleBar title={t("select.selectPlayer")} onBack={handleBack} />}
      footer={<KeyHints hints={["back", "navigate", "confirm"]} />}
    >
      <Menu items={playerMenuItems()} onBack={handleBack} gradient="gradient-sing" layer={1} />
    </Layout>
  );
}
