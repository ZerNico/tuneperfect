import { getRouteApi, useNavigate } from "@tanstack/solid-router";
import { createSignal } from "solid-js";

import Layout from "~/components/layout";
import Menu, { select, type MenuItem } from "~/components/menu";
import SettingsFooter from "~/components/settings-footer";
import TitleBar from "~/components/title-bar";
import { t } from "~/lib/i18n";
import { playSound } from "~/lib/sound";
import { getColorVar, MIC_COLORS } from "~/lib/utils/color";
import { type Microphone, settingsStore } from "~/stores/settings";

const route = getRouteApi("/settings/microphones/phone/$id");

/** A phone slot: a player spot sung on a lobby player's phone, with its colour and delay. */
export default function PhoneSlotScreen() {
  const navigate = useNavigate();
  const onBack = () => {
    playSound("confirm");
    navigate({ to: "/settings/microphones" });
  };

  const params = route.useParams();
  const id = () => {
    const id = Number.parseInt(params().id, 10);
    return Number.isNaN(id) ? -1 : id;
  };

  const existing = settingsStore.microphones()[id()];
  const [slot, setSlot] = createSignal<Microphone>(
    existing?.kind === "phone"
      ? existing
      : {
          kind: "phone",
          name: "",
          channel: 0,
          color: settingsStore.freeMicColor(id()),
          delay: 200,
          gain: 1,
          threshold: 1,
        },
  );

  const save = () => {
    settingsStore.saveMicrophone(id(), slot());
    onBack();
  };
  const remove = () => {
    settingsStore.deleteMicrophone(id());
    onBack();
  };

  const items: MenuItem[] = [
    select({
      label: t("settings.sections.microphones.color"),
      value: () => slot().color,
      onChange: (color: string) => setSlot((prev) => ({ ...prev, color })),
      options: [...MIC_COLORS],
      renderValue: (color: string | null) => (
        <div
          class="h-8 w-8 rounded-full border-[0.2cqw] border-white"
          style={{ background: color ? getColorVar(color, 500) : "transparent" }}
        />
      ),
    }),
    {
      type: "slider",
      label: t("settings.sections.microphones.delay"),
      value: () => slot().delay,
      min: 0,
      max: 500,
      step: 10,
      onInput: (delay: number) => setSlot((prev) => ({ ...prev, delay })),
    },
    // A new slot isn't saved yet, so there's nothing to delete.
    ...(existing?.kind === "phone"
      ? [{ type: "button", label: t("settings.delete"), action: remove } satisfies MenuItem]
      : []),
    { type: "button", label: t("settings.save"), action: save },
  ];

  return (
    <Layout
      intent="secondary"
      header={
        <TitleBar title={t("settings.title")} description={t("settings.sections.microphones.phone")} onBack={onBack} />
      }
      footer={<SettingsFooter />}
    >
      <Menu items={items} onBack={onBack} />
    </Layout>
  );
}
