import { useNavigate } from "@tanstack/solid-router";
import { createSignal, Show } from "solid-js";

import JoinPanel from "~/components/join-panel";
import Layout from "~/components/layout";
import Menu, { select, type MenuItem } from "~/components/menu";
import SettingsFooter from "~/components/settings-footer";
import TitleBar from "~/components/title-bar";
import { t } from "~/lib/i18n";
import { playSound } from "~/lib/sound";
import { lobbyStore } from "~/stores/lobby";
import { MAX_MICROPHONES, settingsStore } from "~/stores/settings";

/** Whether players may sing with their phone, and how they do it. */
export default function PhonesScreen() {
  const navigate = useNavigate();
  const onBack = () => {
    playSound("confirm");
    navigate({ to: "/settings/microphones" });
  };

  const [enabled, setEnabled] = createSignal(settingsStore.general().phoneMicrophones);
  const [delay, setDelay] = createSignal(settingsStore.general().phoneDelay);

  const save = () => {
    settingsStore.saveGeneral({ ...settingsStore.general(), phoneMicrophones: enabled(), phoneDelay: delay() });
    onBack();
  };

  const items: MenuItem[] = [
    select({
      label: t("settings.sections.microphones.phonesEnabled"),
      value: () => (enabled() ? "yes" : "no"),
      options: ["yes", "no"],
      onChange: (value) => setEnabled(value === "yes"),
      renderValue: (value) => t(`common.${value as "yes" | "no"}`),
    }),
    {
      type: "slider",
      label: t("settings.sections.microphones.delay"),
      value: delay,
      min: 0,
      max: 500,
      step: 10,
      onInput: setDelay,
    },
    { type: "button", label: t("settings.save"), action: save },
  ];

  return (
    <Layout
      intent="secondary"
      header={
        <TitleBar title={t("settings.title")} description={t("settings.sections.microphones.phones")} onBack={onBack} />
      }
      footer={<SettingsFooter />}
    >
      <div class="flex h-full gap-[3cqw]">
        <div class="flex min-w-0 grow flex-col gap-[2cqh]">
          <Menu class="h-auto grow-0" items={items} onBack={onBack} />
          <div class="flex max-w-[60cqw] flex-col gap-[1cqh] px-[1cqw] text-[1.1cqw] text-white/80">
            <p>{t("settings.sections.microphones.phonesHow")}</p>
            <p>{t("settings.sections.microphones.phonesSpots", { count: MAX_MICROPHONES })}</p>
          </div>
        </div>
        <Show
          when={lobbyStore.lobby()}
          fallback={
            <p class="w-[22cqw] shrink-0 self-center text-center text-[1.1cqw] text-white/60">
              {t("settings.sections.microphones.phonesOffline")}
            </p>
          }
        >
          {(lobby) => <JoinPanel code={lobby().lobby.id} vertical class="w-[22cqw] shrink-0 self-center" />}
        </Show>
      </div>
    </Layout>
  );
}
