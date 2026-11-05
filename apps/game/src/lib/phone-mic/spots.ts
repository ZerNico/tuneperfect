import type { User } from "~/lib/types";
import { MIC_COLORS } from "~/lib/utils/color";
import { isApiUser } from "~/lib/utils/user";
import { lobbyStore } from "~/stores/lobby";
import type { PlayerSelection } from "~/stores/round";
import { MAX_MICROPHONES, type Microphone, settingsStore } from "~/stores/settings";

import { phoneMics } from "./index";

/**
 * The player spots of a song: the wired microphones first, then, while phones may sing and
 * there's a lobby, phone spots up to `MAX_MICROPHONES`. Whoever is picked for a phone spot sings
 * on their own phone.
 */
export type Spot = { kind: "wired"; color: string; microphone: Microphone } | { kind: "phone"; color: string };

/** The song setup's (and party modes') player spots, in order. Reactive. */
export function singerSpots(): Spot[] {
  const wired = settingsStore.microphones();
  const spots: Spot[] = wired.map((microphone) => ({ kind: "wired", color: microphone.color, microphone }));
  if (!phoneMics.enabled() || !lobbyStore.lobby()) return spots;

  // Fixed colours the wired microphones don't use, so a spot looks the same whoever sings in it.
  const taken = new Set(wired.map((microphone) => microphone.color));
  const free = MIC_COLORS.filter((color) => !taken.has(color));
  for (let index = wired.length; index < MAX_MICROPHONES; index++) {
    spots.push({ kind: "phone", color: free[index - wired.length] ?? MIC_COLORS[index % MIC_COLORS.length]! });
  }
  return spots;
}

/** Only lobby members have a phone to sing on: local players and guests need a wired microphone. */
export function canSingOnPhone(user: User): boolean {
  return isApiUser(user);
}

/**
 * A phone singer's stand-in for a wired microphone: its colour, and the phones' delay. The phone
 * stamps each frame with when it was sung, but singers still come in late on the game's clock by
 * the time the music takes to reach them, like on a wired microphone.
 */
function phoneMicrophone(name: string, color: string): Microphone {
  return { name, color, channel: 0, delay: settingsStore.general().phoneDelay, gain: 1, threshold: 1 };
}

/**
 * `player` singing `voice` in `spot`, or null when they can't (a local player in a phone spot).
 * `color` replaces the spot's own, e.g. a party mode's side colour.
 */
export function spotSelection(spot: Spot, player: User, voice: number, color?: string): PlayerSelection | null {
  if (spot.kind === "wired") {
    return { player, voice, microphone: color ? { ...spot.microphone, color } : spot.microphone };
  }
  if (!canSingOnPhone(player)) return null;
  return {
    player,
    voice,
    microphone: phoneMicrophone(player.username ?? "", color ?? spot.color),
    phone: { userId: player.id },
  };
}
