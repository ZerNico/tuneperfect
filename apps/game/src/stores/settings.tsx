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

/** The settings (a reactive store). */
export const settings = () => settingsStoreInstance.state;
/** Replaces all settings. */
export const setSettings = settingsStoreInstance.replace;
/** @deprecated Path setter, use the `settingsStore` methods (or `settingsStore.update`) instead. */
export const updateSettings = settingsStoreInstance.update;
export const initializeSettings = settingsStoreInstance.initialize;

export type Microphone = SettingsStore["microphones"][number];
/** Players per round, so microphones: wired ones and phone slots together. */
export const MAX_MICROPHONES = 4;

export type VolumeSettings = SettingsStore["volume"];
export type GeneralSettings = SettingsStore["general"];

function createSettingsStore() {
  const state = settingsStoreInstance.state;
  const setState = settingsStoreInstance.setState;

  const volume = () => state.volume;
  const microphones = () => state.microphones;
  const general = () => state.general;

  const saveMicrophone = (index: number, microphone: Microphone) => {
    setState((draft) => {
      draft.microphones[index] = microphone;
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
    setState((draft) => {
      draft.microphones.splice(index, 1);
    });
  };

  const saveVolume = (volume: VolumeSettings) => {
    setState((draft) => {
      // Leaf by leaf: only readers of a volume that changed run again.
      Object.assign(draft.volume, volume);
    });
  };

  const getVolume = (key: keyof VolumeSettings) => {
    return volume()[key] * volume().master;
  };

  const saveGeneral = (general: GeneralSettings) => {
    setState((draft) => {
      Object.assign(draft.general, general);
    });
  };

  const setGeneral = <K extends keyof GeneralSettings>(key: K, value: GeneralSettings[K]) => {
    setState((draft) => {
      draft.general[key] = value;
    });
  };

  const songPaths = () => state.songs.paths;

  const addSongPath = (path: string) => {
    setState((draft) => {
      if (!draft.songs.paths.includes(path)) draft.songs.paths.push(path);
    });
  };

  const removeSongPath = (path: string) => {
    setState((draft) => {
      const index = draft.songs.paths.indexOf(path);
      if (index !== -1) draft.songs.paths.splice(index, 1);
    });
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
    setGeneral,
    songPaths,
    addSongPath,
    removeSongPath,
    /** Draft setter for anything without its own method. */
    update: setState,
  };
}

export const settingsStore = createSettingsStore();
