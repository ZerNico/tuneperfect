import { useNavigate } from "@tanstack/solid-router";
import { createMemo } from "solid-js";
import IconPhone from "~icons/ph/device-mobile-fill";
import IconMicVocal from "~icons/ph/microphone-stage-fill";

import Layout from "~/components/layout";
import SettingsFooter from "~/components/settings-footer";
import TitleBar from "~/components/title-bar";
import CardGrid, { type GridCard } from "~/components/ui/card-grid";
import { t } from "~/lib/i18n";
import { playSound } from "~/lib/sound";
import { getColorVar } from "~/lib/utils/color";
import { MAX_MICROPHONES, settingsStore } from "~/stores/settings";

export default function MicrophonesScreen() {
  const navigate = useNavigate();
  const onBack = () => {
    playSound("confirm");
    void navigate({ to: "/settings" });
  };

  const cards = createMemo(() => {
    const microphones = settingsStore.microphones();
    const cards: GridCard[] = microphones.map((microphone, index) =>
      microphone.kind === "phone"
        ? {
            id: String(index),
            label: t("select.phoneLabel", { number: index + 1 }),
            subtitle: t("settings.sections.microphones.phoneTiming"),
            visual: <IconPhone class="drop-shadow-sm" style={{ color: getColorVar(microphone.color, 300) }} />,
            accent: microphone.color,
            action: () => navigate({ to: "/settings/microphones/phone/$id", params: { id: index.toString() } }),
          }
        : {
            id: String(index),
            label: microphone.name,
            subtitle: `${t("settings.sections.microphones.channel")} ${microphone.channel + 1}`,
            visual: <IconMicVocal />,
            accent: microphone.color,
            action: () => navigate({ to: "/settings/microphones/$id", params: { id: index.toString() } }),
          },
    );

    // Wired microphones and phone slots share the player spots.
    if (microphones.length < MAX_MICROPHONES) {
      const next = microphones.length.toString();
      cards.push(
        {
          id: "add",
          label: t("settings.sections.microphones.addMicrophone"),
          add: true,
          action: () => navigate({ to: "/settings/microphones/$id", params: { id: next } }),
        },
        {
          id: "add-phone",
          label: t("settings.sections.microphones.addPhone"),
          add: true,
          visual: <IconPhone />,
          action: () => navigate({ to: "/settings/microphones/phone/$id", params: { id: next } }),
        },
      );
    }

    return cards;
  });

  return (
    <Layout
      intent="secondary"
      header={
        <TitleBar title={t("settings.title")} description={t("settings.sections.microphones.title")} onBack={onBack} />
      }
      footer={<SettingsFooter />}
    >
      <div class="flex h-full items-center">
        <CardGrid cards={cards()} onBack={onBack} />
      </div>
    </Layout>
  );
}
