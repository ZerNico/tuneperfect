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
export type Spot = { kind: "wired" | "phone"; color: string; microphone: Microphone };

/** The song setup's (and party modes') player spots, in order. Reactive. */
export function singerSpots(): Spot[] {
  const online = !!lobbyStore.lobby();
  return settingsStore
    .microphones()
    .filter((microphone) => microphone.kind === "wired" || online)
    .map((microphone) => ({ kind: microphone.kind, color: microphone.color, microphone }));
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
 * `color` replaces the spot's own, e.g. a party mode's side colour. A phone slot's delay works
 * like a wired microphone's: the phone stamps each frame with when it was sung, but singers still
 * come in late on the game's clock by the time the music takes to reach them.
 */
export function spotSelection(spot: Spot, player: User, voice: number, color?: string): PlayerSelection | null {
  const microphone = color ? { ...spot.microphone, color } : spot.microphone;
  if (spot.kind === "wired") return { player, voice, microphone };
  if (!canSingOnPhone(player)) return null;
  return { player, voice, microphone: { ...microphone, name: player.username ?? "" }, phone: { userId: player.id } };
}
