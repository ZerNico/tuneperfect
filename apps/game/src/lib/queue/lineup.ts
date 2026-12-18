import { defaultVoice } from "~/lib/game/duet";
import type { Spot } from "~/lib/phone-mic/spots";
import type { User } from "~/lib/types";
import { isApiUser, isGuestUser, isLocalUser } from "~/lib/utils/user";

/** Retain identities, not user records, microphones, or a previous song's duet parts. */
export type Lineup = ({ id: string; kind: Spot["kind"]; voice?: number } | undefined)[];
export type Singer = { player: User; voice: number };
export const singerId = (user: User) =>
  isGuestUser(user) ? "guest" : `${isLocalUser(user) ? "local" : "user"}:${user.id}`;

export function resolveLineup(lineup: Lineup, spots: Spot[], users: User[], voices: number) {
  const roster = new Map(users.map((user) => [singerId(user), user]));
  const count = lineup.filter(Boolean).length;
  let index = 0;
  return lineup.map((slot, position): Singer | undefined => {
    if (!slot) return;
    const user = roster.get(slot.id);
    const voice = slot.voice ?? defaultVoice(index, count, voices);
    index++;
    if (!user || spots[position]?.kind !== slot.kind || (slot.kind === "phone" && !isApiUser(user)) || voice >= voices)
      return;
    if (!isGuestUser(user)) roster.delete(slot.id);
    return { player: user, voice };
  });
}

/**
 * Picking a named player moves them. Anonymous guests on separate wired mics can sing together.
 * A singer without a part (`voice` undefined) gets the default one once the chart is known.
 */
export function assignSinger(
  lineup: Lineup,
  index: number,
  spot: Spot,
  singer: { player: User; voice?: number } | null,
): Lineup {
  const next = [...lineup];
  if (!singer) {
    next[index] = undefined;
    return next;
  }
  const id = singerId(singer.player);
  const previous = next.findIndex((other) => other?.id === id);
  if (!isGuestUser(singer.player) && previous !== -1) next[previous] = undefined;
  next[index] = singer.voice === undefined ? { id, kind: spot.kind } : { id, kind: spot.kind, voice: singer.voice };
  return next;
}

/** `lineup` without the slots whose singer `resolveLineup` couldn't seat anymore (a removed mic or player). */
export const seatedLineup = (lineup: Lineup, singers: (Singer | undefined)[]): Lineup =>
  lineup.map((slot, i) => singers[i] && slot);

/** The singers to prefill for the next songs: who sang where, not their duet parts. */
export const carriedLineup = (lineup: Lineup): Lineup => lineup.map((slot) => slot && { id: slot.id, kind: slot.kind });

/**
 * Singers picked for one song, with the remembered ones in the spots left on "Automatic", as they are when it plays.
 * A remembered named singer who was picked for another spot sings there only.
 */
export function withCarry(picks: Lineup, carry: Lineup): Lineup {
  const taken = new Set(picks.flatMap((slot) => (slot && slot.id !== "guest" ? [slot.id] : [])));
  return Array.from({ length: Math.max(picks.length, carry.length) }, (_, index) => {
    const remembered = carry[index];
    return picks[index] ?? (remembered && !taken.has(remembered.id) ? remembered : undefined);
  });
}

/** The picks after a change made to `withCarry(picks, carry)`: what was picked, plus every spot the change touched. */
export const picksAfter = (picks: Lineup, before: Lineup, after: Lineup): Lineup =>
  after.map((slot, index) => (picks[index] || slot !== before[index] ? slot : undefined));
