import { useQuery } from "@tanstack/solid-query";
import { useNavigate } from "@tanstack/solid-router";
import { createMemo, createSignal, untrack } from "solid-js";

import Layout from "~/components/layout";
import type { MenuItem } from "~/components/menu";
import Menu from "~/components/menu";
import { PartySetup, PartySetupHints, usePartyDraw, usePartySource } from "~/components/party/song-pool";
import TitleBar from "~/components/title-bar";
import { t } from "~/lib/i18n";
import { partyUsers, validatePartyStart } from "~/lib/party/common";
import { versusDrawSize } from "~/lib/party/song-pool";
import { lobbyQueryOptions, queryDataOr } from "~/lib/queries";
import { type Settings, versusStore } from "~/stores/party/versus";

export default function VersusSettingsScreen() {
  const navigate = useNavigate();
  const onBack = () => navigate({ to: "/party" });

  const lobbyQuery = useQuery(() => lobbyQueryOptions());

  // Restarting keeps the options of the game being replaced.
  const [settings, setSettings] = createSignal<Settings>(untrack(() => versusStore.settings()) ?? { jokers: 5 });

  const last = untrack(() => versusStore.state());
  const pool = usePartySource(last.playing ? last.pool.source : undefined);
  const { draw, Loading } = usePartyDraw();

  const startRound = () => {
    // Without the lobby (offline, or still loading) only the local players play.
    const users = partyUsers(queryDataOr(lobbyQuery, null)?.users);
    if (!validatePartyStart(users, "versus")) return;

    const options = settings();
    void draw(pool.source(), versusDrawSize(users.length, options.jokers), (songs) => {
      versusStore.startRound(options, users, songs);
      void navigate({ to: "/party/versus" });
    });
  };

  // A memo: the labels follow the language.
  const baseMenuItems = createMemo((): MenuItem[] => [
    ...pool.items(),
    {
      type: "slider",
      label: t("party.versus.jokers"),
      value: () => settings().jokers,
      onInput: (value) => setSettings((prev) => ({ ...prev, jokers: value })),
      min: 1,
      max: 15,
      step: 1,
    },
  ]);

  // Decided once on entry: starting sets `playing`, which would otherwise swap the menu
  // to Restart/Continue while this page is still transitioning out.
  const resuming = last.playing;

  const menuItems = (): MenuItem[] => {
    if (resuming) {
      return [
        ...baseMenuItems(),
        {
          type: "button",
          label: t("party.versus.restart"),
          action: () => {
            startRound();
          },
        },
        {
          type: "button",
          label: t("party.versus.continue"),
          action: () => {
            void navigate({ to: "/party/versus" });
          },
        },
      ];
    }

    return [
      ...baseMenuItems(),
      {
        type: "button",
        label: t("party.versus.start"),
        action: () => {
          startRound();
        },
      },
    ];
  };

  return (
    <Layout
      intent="secondary"
      header={<TitleBar title={t("party.versus.title")} onBack={onBack} />}
      footer={<PartySetupHints picking={pool.picking()} />}
    >
      <PartySetup pool={pool}>
        <Menu items={menuItems()} onBack={onBack} gradient="gradient-party" />
      </PartySetup>
      <Loading />
    </Layout>
  );
}
