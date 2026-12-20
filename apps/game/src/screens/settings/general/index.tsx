import { useNavigate } from "@tanstack/solid-router";
import { createMemo, createSignal } from "solid-js";
import IconDe from "~icons/circle-flags/de";
import IconEnUs from "~icons/circle-flags/en-us";

import LatencyCalibrationPreview from "~/components/latency-calibration-preview";
import Layout from "~/components/layout";
import { select, type MenuItem } from "~/components/menu";
import Menu from "~/components/menu";
import SettingsFooter from "~/components/settings-footer";
import TitleBar from "~/components/title-bar";
import { t } from "~/lib/i18n";
import { settingsStore } from "~/stores/settings";

export default function GeneralSettingsScreen() {
  const navigate = useNavigate();
  const onBack = () => {
    void navigate({ to: "/settings" });
  };

  // An editable copy of the settings, saved as a whole.
  const [general, setGeneral] = createSignal(() => ({ ...settingsStore.general() }));

  const saveGeneral = () => {
    settingsStore.saveGeneral(general());
    onBack();
  };

  // A memo: the labels follow the language.
  const menuItems = createMemo((): MenuItem[] => [
    select({
      label: t("settings.sections.general.language"),
      value: () => general().language,
      options: ["en", "de"],
      onChange: (value) => setGeneral((prev) => ({ ...prev, language: value })),
      renderValue: () => (general().language === "en" ? <IconEnUs /> : general().language === "de" ? <IconDe /> : null),
    }),
    select({
      label: t("settings.sections.general.forceOfflineMode"),
      value: () => (general().forceOfflineMode ? "yes" : "no"),
      options: ["yes", "no"],
      onChange: (value) => setGeneral((prev) => ({ ...prev, forceOfflineMode: value === "yes" })),
      renderValue: (value) => t(`common.${value as "yes" | "no"}`),
    }),
    select({
      label: t("settings.sections.general.showNoteSegments"),
      value: () => (general().showNoteSegments ? "yes" : "no"),
      options: ["no", "yes"],
      onChange: (value) => setGeneral((prev) => ({ ...prev, showNoteSegments: value === "yes" })),
      renderValue: (value) => t(`common.${value as "yes" | "no"}`),
    }),
    select({
      label: t("settings.sections.general.difficulty"),
      value: () => general().difficulty,
      options: ["easy", "medium", "hard"],
      onChange: (value) => setGeneral((prev) => ({ ...prev, difficulty: value as "easy" | "medium" | "hard" })),
      renderValue: (value) => t(`settings.sections.general.difficultyOptions.${value as "easy" | "medium" | "hard"}`),
    }),
    select({
      label: t("settings.sections.general.audioMode"),
      value: () => general().audioMode,
      options: ["normal", "preferInstrumental"],
      onChange: (value) => setGeneral((prev) => ({ ...prev, audioMode: value as "normal" | "preferInstrumental" })),
      renderValue: (value) =>
        t(`settings.sections.general.audioModeOptions.${value as "normal" | "preferInstrumental"}`),
    }),
    select({
      label: t("settings.sections.general.micPlayback"),
      value: () => (general().micPlaybackEnabled ? "yes" : "no"),
      options: ["yes", "no"],
      onChange: (value) => setGeneral((prev) => ({ ...prev, micPlaybackEnabled: value === "yes" })),
      renderValue: (value) => t(`common.${value as "yes" | "no"}`),
    }),
    select({
      label: t("settings.sections.general.songSelectStyle"),
      value: () => general().songSelectStyle,
      options: ["coverflow", "grid"],
      onChange: (value) => setGeneral((prev) => ({ ...prev, songSelectStyle: value as "coverflow" | "grid" })),
      renderValue: (value) => t(`settings.sections.general.songSelectStyleOptions.${value as "coverflow" | "grid"}`),
    }),
    select({
      label: t("settings.sections.general.singingView"),
      value: () => general().singingView,
      options: ["classic", "scrolling"],
      onChange: (value) => setGeneral((prev) => ({ ...prev, singingView: value as "classic" | "scrolling" })),
      renderValue: (value) => t(`settings.sections.general.singingViewOptions.${value as "classic" | "scrolling"}`),
    }),
    select({
      label: t("settings.sections.general.visualEffects"),
      value: () => general().visualEffects,
      options: ["full", "reduced"],
      onChange: (value) => setGeneral((prev) => ({ ...prev, visualEffects: value as "full" | "reduced" })),
      renderValue: (value) => t(`settings.sections.general.visualEffectsOptions.${value as "full" | "reduced"}`),
    }),
    {
      type: "slider",
      label: t("settings.sections.general.outputLatency"),
      value: () => general().outputLatency,
      min: -750,
      max: 750,
      step: 10,
      onInput: (value) => setGeneral((prev) => ({ ...prev, outputLatency: value })),
      renderValue: (value) => `${value > 0 ? "+" : ""}${value} ms`,
    },
    {
      type: "custom",
      render: (ctx) => (
        <LatencyCalibrationPreview
          outputLatency={() => general().outputLatency}
          selected={ctx.selected}
          gradient={ctx.gradient}
        />
      ),
    },
    {
      type: "button",
      label: t("settings.save"),
      action: saveGeneral,
    },
  ]);

  return (
    <Layout
      intent="secondary"
      header={
        <TitleBar title={t("settings.title")} description={t("settings.sections.general.title")} onBack={onBack} />
      }
      footer={<SettingsFooter />}
    >
      <Menu items={menuItems()} onBack={onBack} />
    </Layout>
  );
}
