import { useNavigate } from "@tanstack/solid-router";
import { createMemo } from "solid-js";

import Layout from "~/components/layout";
import Menu, { type MenuItem } from "~/components/menu";
import SettingsFooter from "~/components/settings-footer";
import TitleBar from "~/components/title-bar";
import { t } from "~/lib/i18n";

export default function CreditsScreen() {
  const navigate = useNavigate();
  const onBack = () => navigate({ to: "/settings" });

  // A memo: the labels follow the language.
  const menuItems = createMemo((): MenuItem[] => [
    {
      type: "button",
      label: "UltraStar Play",
      // Opens in the browser; the app window never navigates away.
      action: () => window.open("https://ultrastar-play.com"),
    },
    {
      type: "button",
      label: "USDB Syncer",
      action: () => window.open("https://github.com/bohning/usdb_syncer"),
    },
    {
      type: "button",
      label: "Karol Szcześniak",
    },
    {
      type: "button",
      label: t("settings.sections.credits.soundsKenney"),
      action: () => window.open("https://kenney.nl"),
    },
    {
      type: "button",
      label: t("settings.sections.credits.soundsFreesound"),
      action: () => window.open("https://freesound.org"),
    },
  ]);

  return (
    <Layout
      intent="secondary"
      header={<TitleBar title={t("settings.sections.credits.title")} onBack={onBack} />}
      footer={<SettingsFooter />}
    >
      <Menu items={menuItems()} onBack={onBack} />
    </Layout>
  );
}
