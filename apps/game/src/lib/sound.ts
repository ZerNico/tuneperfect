import { Howl } from "howler";
import { untrack } from "solid-js";

import SoundConfirm from "~/assets/sounds/confirm.mp3?url";
import SoundCountTick from "~/assets/sounds/count-tick.ogg?url";
import SoundSelect from "~/assets/sounds/select.mp3?url";
import SoundTierA from "~/assets/sounds/tier-a.mp3?url";
import SoundTierAPlus from "~/assets/sounds/tier-aplus.mp3?url";
import SoundTierB from "~/assets/sounds/tier-b.mp3?url";
import SoundTierC from "~/assets/sounds/tier-c.mp3?url";
import SoundTierD from "~/assets/sounds/tier-d.mp3?url";
import SoundTierE from "~/assets/sounds/tier-e.mp3?url";
import SoundTierS from "~/assets/sounds/tier-s.mp3?url";
import SoundTierSPlus from "~/assets/sounds/tier-splus.mp3?url";
import { settingsStore, type VolumeSettings } from "~/stores/settings";

interface SoundDefinition {
  src: string;
  category: keyof Pick<VolumeSettings, "menu" | "effects">;
  // Per-sound gain so clips normalized to 0 dB sit at a sensible level.
  gain: number;
}

const sounds = {
  confirm: { src: SoundConfirm, category: "menu", gain: 1 },
  select: { src: SoundSelect, category: "menu", gain: 1 },
  // Results screen. Nothing plays while singing: the microphones would pick it up, and it distracts.
  countTick: { src: SoundCountTick, category: "effects", gain: 0.4 },
  // Levelled against each other (better ranks are a bit louder), so one gain for all.
  tierE: { src: SoundTierE, category: "effects", gain: 0.8 },
  tierD: { src: SoundTierD, category: "effects", gain: 0.8 },
  tierC: { src: SoundTierC, category: "effects", gain: 0.8 },
  tierB: { src: SoundTierB, category: "effects", gain: 0.8 },
  tierA: { src: SoundTierA, category: "effects", gain: 0.8 },
  tierAPlus: { src: SoundTierAPlus, category: "effects", gain: 0.8 },
  tierS: { src: SoundTierS, category: "effects", gain: 0.8 },
  tierSPlus: { src: SoundTierSPlus, category: "effects", gain: 0.8 },
} as const satisfies Record<string, SoundDefinition>;

export type SoundName = keyof typeof sounds;

const instances = new Map<SoundName, Howl>();

function getInstance(name: SoundName) {
  let instance = instances.get(name);
  if (!instance) {
    const definition = sounds[name];
    // Menu sounds stream through HTML5 audio as before; effects use Web Audio
    // for low latency and overlapping playback.
    instance = new Howl({ src: [definition.src], preload: true, html5: definition.category === "menu" });
    instances.set(name, instance);
  }

  return instance;
}

for (const name of Object.keys(sounds) as SoundName[]) {
  getInstance(name);
}

interface PlaySoundOptions {
  // Playback rate, e.g. to raise the pitch of consecutive stars.
  rate?: number;
  /** Extra volume factor, e.g. to keep several simultaneous sounds from adding up. */
  gain?: number;
}

/** Returns a function that cuts this sound off, with a fade too short to notice but long enough not to click. */
export function playSound(name: SoundName, options: PlaySoundOptions = {}): () => void {
  const definition = sounds[name];
  // A peek: sounds are played from handlers and effects, and the volume at that moment is all that counts.
  const volume = untrack(() => settingsStore.getVolume(definition.category)) * definition.gain * (options.gain ?? 1);
  if (volume <= 0) {
    return () => {};
  }

  const instance = getInstance(name);
  const id = instance.play();
  instance.volume(volume, id);
  if (options.rate !== undefined) {
    instance.rate(options.rate, id);
  }

  return () => {
    if (!instance.playing(id)) return;
    instance.once("fade", () => instance.stop(id), id);
    instance.fade(volume, 0, 60, id);
  };
}
