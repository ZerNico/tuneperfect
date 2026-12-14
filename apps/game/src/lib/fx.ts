import { untrack } from "solid-js";

import { settingsStore } from "~/stores/settings";

/**
 * Whether decorative effects (particles, confetti, motion blur)
 * should render. Text feedback stays visible either way.
 */
export function effectsEnabled() {
  return settingsStore.general().visualEffects === "full";
}

/** `effectsEnabled` as it is right now, for animations started from code (handlers, effects): a deliberate peek. */
export const effectsEnabledNow = () => untrack(effectsEnabled);

export function randomBetween(min: number, max: number) {
  return min + Math.random() * (max - min);
}
