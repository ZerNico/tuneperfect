import { getRouteApi, useNavigate } from "@tanstack/solid-router";
import { createMemo, createSignal } from "solid-js";

import Layout from "~/components/layout";
import Menu, { select, type MenuItem } from "~/components/menu";
import SettingsFooter from "~/components/settings-footer";
import TitleBar from "~/components/title-bar";
import { t } from "~/lib/i18n";
import { playSound } from "~/lib/sound";
import { getColorVar, MIC_COLORS } from "~/lib/utils/color";
import { settingsStore } from "~/stores/settings";

const route = getRouteApi("/settings/microphones/phone/$id");

/** A phone slot keeps its colour even when different singers use it. */
export default function PhoneSlotScreen() {
  const navigate = useNavigate();
  const onBack = () => {
    playSound("confirm");
    void navigate({ to: "/settings/microphones" });
  };

  const params = route.useParams();
  const id = () => {
    const id = Number.parseInt(params().id, 10);
    return Number.isNaN(id) ? -1 : id;
  };

  const existing = () => settingsStore.microphones()[id()]?.kind === "phone";
  const [color, setColor] = createSignal(() => {
    const slot = settingsStore.microphones()[id()];
    return slot?.kind === "phone" ? slot.color : settingsStore.freeMicColor(id());
  });

  const save = () => {
    settingsStore.saveMicrophone(id(), { kind: "phone", color: color() });
    onBack();
  };
  const remove = () => {
    settingsStore.deleteMicrophone(id());
    onBack();
  };

  const items = createMemo((): MenuItem[] => [
    {
      type: "custom",
      interactive: false,
      render: () => (
        <p class="mx-auto max-w-196 pb-5 text-center text-xl leading-relaxed font-bold text-white/85">
          {t("settings.sections.microphones.phoneHint")}
        </p>
      ),
    },
    select({
      label: t("settings.sections.microphones.color"),
      value: color,
      onChange: (color: string) => setColor(color),
      options: [...MIC_COLORS],
      renderValue: (color: string | null) => (
        <div
          class="h-8 w-8 rounded-full border-[0.2cqw] border-white"
          style={{ background: color ? getColorVar(color, 500) : "transparent" }}
        />
      ),
    }),
    // A new slot isn't saved yet, so there's nothing to delete.
    ...(existing() ? [{ type: "button", label: t("settings.delete"), action: remove } satisfies MenuItem] : []),
    { type: "button", label: t("settings.save"), action: save },
  ]);

  return (
    <Layout
      intent="secondary"
      header={
        <TitleBar
          title={t("settings.title")}
          description={t("select.phoneLabel", { number: id() + 1 })}
          onBack={onBack}
        />
      }
      footer={<SettingsFooter />}
    >
      <Menu items={items()} onBack={onBack} />
    </Layout>
  );
}
