import { MIC_COLORS } from "~/lib/utils/color";

import { createPersistentStore } from "../lib/utils/store";
import { type SettingsStore, settingsStoreSchema } from "./settings-schema";

export type { SettingsStore } from "./settings-schema";

const defaultSettings: SettingsStore = {
  version: "1.0.0",
  general: {
    language: "en",
    forceOfflineMode: false,
    showNoteSegments: false,
    difficulty: "easy",
    audioMode: "normal",
    micPlaybackEnabled: false,
    songSelectStyle: "coverflow",
    singingView: "classic",
    outputLatency: 0,
    visualEffects: "full",
  },
  volume: {
    master: 1,
    game: 1,
    preview: 0.5,
    menu: 0.5,
    micPlayback: 1,
    effects: 0.5,
  },
  microphones: [],
  songs: {
    paths: [],
  },
};

const settingsStoreInstance = createPersistentStore({
  filename: "settings.json",
  schema: settingsStoreSchema,
  defaults: defaultSettings,
});

export const settings = settingsStoreInstance.settings;
export const setSettings = settingsStoreInstance.setSettings;
export const updateSettings = settingsStoreInstance.updateSettings;
export const initializeSettings = settingsStoreInstance.initialize;

export type Microphone = SettingsStore["microphones"][number];
/** Players per round, so microphones: wired ones and phone slots together. */
export const MAX_MICROPHONES = 4;

export type VolumeSettings = SettingsStore["volume"];
export type GeneralSettings = SettingsStore["general"];

function createSettingsStore() {
  const volume = () => settings().volume;
  const microphones = () => settings().microphones;
  const general = () => settings().general;

  const saveMicrophone = (index: number, microphone: Microphone) => {
    updateSettings("microphones", (prev) => {
      const next = [...prev];
      next[index] = microphone;
      return next;
    });
  };

  /** A colour no other microphone uses, for a new one; the first colour once all are taken. */
  const freeMicColor = (exceptIndex?: number): string => {
    const taken = new Set(
      microphones().flatMap((microphone, index) => (index === exceptIndex ? [] : [microphone.color])),
    );
    return MIC_COLORS.find((color) => !taken.has(color)) ?? MIC_COLORS[0];
  };

  const deleteMicrophone = (index: number) => {
    updateSettings("microphones", (prev) => {
      const next = [...prev];
      next.splice(index, 1);
      return next;
    });
  };

  const saveVolume = (settings: VolumeSettings) => {
    updateSettings("volume", settings);
  };

  const getVolume = (key: keyof VolumeSettings) => {
    return volume()[key] * volume().master;
  };

  const saveGeneral = (settings: GeneralSettings) => {
    updateSettings("general", settings);
  };

  return {
    microphones,
    saveMicrophone,
    freeMicColor,
    deleteMicrophone,
    volume,
    saveVolume,
    getVolume,
    general,
    saveGeneral,
  };
}

export const settingsStore = createSettingsStore();
