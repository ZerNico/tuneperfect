import type { User } from "~/lib/types";
import { isApiUser } from "~/lib/utils/user";
import { lobbyStore } from "~/stores/lobby";
import type { PlayerSelection } from "~/stores/round";
import { type Microphone, settingsStore } from "~/stores/settings";

/**
 * The player spots of a song, one per microphone in the settings, in their order: a wired
 * microphone, or a phone slot. Whoever is picked for a phone slot sings on their own phone, so
 * those only count while there's a lobby to pick from.
 */
export type Spot = Microphone;

/** The song setup's (and party modes') player spots, in order. Reactive. */
export function singerSpots(): Spot[] {
  const online = !!lobbyStore.lobby();
  return settingsStore.microphones().filter((microphone) => microphone.kind === "wired" || online);
}

/** Whether any phone slots are set up (they may still need a lobby to count). Reactive. */
export function hasPhoneSlots(): boolean {
  return settingsStore.microphones().some((microphone) => microphone.kind === "phone");
}

/** Only lobby members have a phone to sing on: local players and guests need a wired microphone. */
export function canSingOnPhone(user: User): boolean {
  return isApiUser(user);
}

/**
 * `player` singing `voice` in `spot`, or null when they can't (a local player in a phone spot).
 * `color` replaces the spot's own, e.g. a party mode's side colour.
 */
export function spotSelection(spot: Spot, player: User, voice: number, color?: string): PlayerSelection | null {
  const microphone = color ? { ...spot, color } : spot;
  if (microphone.kind === "wired") return { player, voice, microphone };
  if (!canSingOnPhone(player)) return null;
  return { player, voice, microphone, phone: { userId: player.id } };
}

/** Prefer the first configured pair that works. Side colours stay fixed even when singers swap devices. */
export function duelSpots(spots: readonly Spot[], a: User, b: User): [Spot, Spot] | null {
  const fits = (spot: Spot, user: User) => spot.kind === "wired" || canSingOnPhone(user);
  for (const [index, first] of spots.entries()) {
    for (const second of spots.slice(index + 1)) {
      if (fits(first, a) && fits(second, b)) return [first, second];
      if (fits(first, b) && fits(second, a)) return [second, first];
    }
  }
  return null;
}
