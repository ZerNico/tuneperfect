import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query";
import { useNavigate } from "@tanstack/solid-router";
import type { Accessor } from "solid-js";
import { createMemo, Errored, Loading, onSettled } from "solid-js";
import IconBuilding from "~icons/ph/buildings-fill";
import IconX from "~icons/ph/x-bold";

import TagChip from "~/components/fx/tag-chip";
import KeyHints from "~/components/key-hints";
import Layout from "~/components/layout";
import type { MenuItem } from "~/components/menu";
import Menu from "~/components/menu";
import TitleBar from "~/components/title-bar";
import { useNavigation } from "~/hooks/navigation";
import { t } from "~/lib/i18n";
import { client } from "~/lib/orpc";
import { availableClubsQueryOptions, highscoreQueryKeyRoot, lobbyQueryOptions, queryDataOr } from "~/lib/queries";

export default function SelectClubScreen() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const onBack = () => navigate({ to: "/lobby" });

  const lobbyQuery = useQuery(() => lobbyQueryOptions());
  const availableClubsQuery = useQuery(() => availableClubsQueryOptions());

  // Set when the screen is left: a selection that finishes afterwards must not navigate.
  let left = false;
  onSettled(() => () => {
    left = true;
  });

  const updateSelectedClubMutation = useMutation(() =>
    client.lobby.updateSelectedClub.mutationOptions({
      onSuccess: async () => {
        // Highscores are ranked within the club.
        await Promise.all([
          queryClient.invalidateQueries(lobbyQueryOptions()),
          queryClient.invalidateQueries({ queryKey: highscoreQueryKeyRoot }),
        ]);
        if (!left) void navigate({ to: "/lobby" });
      },
    }),
  );

  // The selected club is secondary: the list works without it while the lobby loads.
  const selectedClubId = () => queryDataOr(lobbyQuery, null)?.selectedClub?.id;

  const menuItems: Accessor<MenuItem[]> = createMemo(() => {
    const items: MenuItem[] = [];
    const clubs = availableClubsQuery.data;
    const selected = selectedClubId();

    // Option to clear selection
    if (selected) {
      items.push({
        type: "button",
        label: (
          <div class="flex items-center gap-3">
            <IconX class="h-4 w-4" />
            <span>{t("lobby.noClub")}</span>
          </div>
        ),
        action: () => void updateSelectedClubMutation.mutate({ clubId: null }),
      });
    }

    // Available clubs; the current one is marked and is where the cursor starts.
    for (const club of clubs) {
      const isSelected = club.id === selected;
      items.push({
        type: "button",
        label: (
          <div class="flex items-center gap-3">
            <IconBuilding class="h-4 w-4" />
            <span>{club.name}</span>
            {isSelected && <TagChip label={t("lobby.current")} class="text-xs" />}
          </div>
        ),
        action: () => {
          if (isSelected) void navigate({ to: "/lobby" });
          else void updateSelectedClubMutation.mutate({ clubId: club.id });
        },
      });
    }

    return items;
  });

  // "No Club" comes first when a club is selected, so the current club sits at 1 + its index.
  const currentIndex = createMemo(() => {
    const selectedId = selectedClubId();
    if (!selectedId) return undefined;
    const index = queryDataOr(availableClubsQuery, []).findIndex((club) => club.id === selectedId);
    return index >= 0 ? index + 1 : undefined;
  });

  return (
    <Layout
      intent="secondary"
      header={<TitleBar title={t("lobby.selectClub")} onBack={onBack} />}
      footer={<KeyHints hints={["back", "navigate", "confirm"]} />}
    >
      {/* The header, the hints and Back stay while the clubs load or if they can't. */}
      <Errored fallback={<ClubsUnavailable message={t("lobby.clubsFailed")} onBack={onBack} />}>
        <Loading fallback={<ClubsUnavailable onBack={onBack} />}>
          <Menu items={menuItems()} onBack={onBack} gradient="gradient-lobby" initialIndex={currentIndex()} />
        </Loading>
      </Errored>
    </Layout>
  );
}

/** Stands in for the club list: Back still works. */
function ClubsUnavailable(props: { message?: string; onBack: () => void }) {
  useNavigation(() => ({ actions: { back: props.onBack } }));
  return <p class="text-center text-2xl text-white/60">{props.message}</p>;
}
