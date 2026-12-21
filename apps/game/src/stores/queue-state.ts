import { useQuery } from "@tanstack/solid-query";
import { type Accessor, createEffect, createMemo, createSignal, onSettled, snapshot } from "solid-js";

import { t } from "~/lib/i18n";
import { currentSongId } from "~/lib/library/song-id";
import type { LibraryEntry, SongRef } from "~/lib/library/types";
import { phoneMics } from "~/lib/phone-mic";
import { type Spot, singerSpots, spotSelection } from "~/lib/phone-mic/spots";
import { lobbyQueryOptions, queryDataOr } from "~/lib/queries";
import {
  assignSinger,
  type Lineup,
  picksAfter,
  resolveLineup,
  seatedLineup,
  type Singer,
  singerId,
  withCarry,
} from "~/lib/queue/lineup";
import { createQueueSession, type QueueItem } from "~/lib/queue/session";
import type { ApiUser, User } from "~/lib/types";
import { type Song, voiceCount } from "~/lib/ultrastar/song";
import { isApiUser } from "~/lib/utils/user";
import { libraryStore } from "~/stores/library";
import { lobbyStore } from "~/stores/lobby";

function available(ref: SongRef) {
  const entry = libraryStore.resolve(ref);
  return !!entry && libraryStore.playable(entry);
}
// Like roundSummary: the library's current id, so an edited local song (new hash, same path) waits only once.
const session = createQueueSession(available, currentSongId);
// Keep the live query accessor, not a second copy of the lobby one flush behind.
const [roster, setRoster] = createSignal<{ read: Accessor<ApiUser[]> }>();
const online = () => roster()?.read() ?? [];
const users = (): User[] => [
  { id: "guest", username: t("common.players.guest"), type: "guest" },
  ...lobbyStore.localPlayersInLobby(),
  ...online(),
];

// Only the next chart. Don't publish the result of a late download to a replacement item.
const [staged, setStaged] = createSignal<{ entry: LibraryEntry; song: Song }>();
const chart = (item: QueueItem) => {
  // Medleys assign parts independently for each song, not from the first chart.
  if (item.medley) return undefined;
  const entry = libraryStore.resolve(item.ref);
  return entry?.local ?? (entry && staged()?.entry === entry ? staged()?.song : undefined);
};
async function load(item: QueueItem): Promise<Song[]> {
  if (item.medley)
    return item.medley.map(({ song }) => {
      const entry = libraryStore.resolve(song.ref);
      if (!entry?.local || !libraryStore.playable(entry)) throw new Error("Unavailable medley song");
      return entry.local;
    });
  const entry = libraryStore.resolve(item.ref);
  if (!entry || !libraryStore.playable(entry)) throw new Error("Unavailable queue item");
  const song = await libraryStore.load(entry);
  if (session.next()?.id === item.id && libraryStore.resolve(item.ref) === entry) setStaged({ entry, song });
  return [song];
}

/** A single lobby observer supplies the same roster to every connected phone and to the TV. */
export function useQueueHost(hasConnections: () => boolean) {
  const lobby = createMemo(() => lobbyStore.lobby()?.lobby.id);
  const needsRoster = createMemo(() => !!lobby() && (hasConnections() || session.count() > 0));
  // Own the observer only while the roster is needed. Changing its enabled option in
  // place relays connection changes through the query cache a flush later.
  const rosterQuery = createMemo(() => (needsRoster() ? useQuery(lobbyQueryOptions) : undefined));
  const members = createMemo(() => {
    const query = rosterQuery();
    if (!query) return [];
    void query.dataUpdatedAt;
    return snapshot(queryDataOr(query, null)?.users ?? []);
  });
  onSettled(() => {
    setRoster({ read: members });
    return () => setRoster(undefined);
  });
  createEffect(
    lobby,
    () => {
      session.clearRequests();
    },
    { defer: true },
  );

  // Coalesce edits. No speculative playlist walk or retry loop on failure. The library shares
  // an in-flight load with Next song and bounds all actual downloads.
  const nextEntry = createMemo(() => {
    const item = session.next();
    return item?.ref && libraryStore.resolve(item.ref);
  });
  createEffect(nextEntry, (entry) => {
    if (!entry || entry.local) {
      // chart() already ignores a stale chart. This only frees it early.
      setStaged(undefined);
      return;
    }
    const timer = setTimeout(() => {
      const item = session.next();
      if (item?.ref && libraryStore.resolve(item.ref) === entry) void load(item).catch(() => {});
    }, 350);
    return () => clearTimeout(timer);
  });
}

/** The part count of the row's chart, when it's known: a USDB song's loads only once it's next. */
function knownVoices(item: QueueItem, song = chart(item)) {
  if (item.medley) return 1;
  return song ? voiceCount(song) : undefined;
}
/** Without a chart, parts picked while it was known (then moved down the queue) stay until it's known again. */
const voiceLimit = (lineup: Lineup, voices: number | undefined) =>
  voices ?? lineup.reduce((limit, slot) => Math.max(limit, (slot?.voice ?? 0) + 1), 1);

function lineupFor(item: QueueItem, song = chart(item)) {
  const lineup = session.lineupOf(item, session.state().carry);
  const spots = singerSpots();
  const singers = resolveLineup(lineup, spots, users(), voiceLimit(lineup, knownVoices(item, song)));
  const players = singers.flatMap((singer, index) => {
    const spot = spots[index];
    const player = spot && singer && spotSelection(spot, singer.player, singer.voice);
    return player ? [player] : [];
  });
  return { singers, lineup, players };
}

/** Checks a remote or TV pick against the roster and the spot. A part only counts for a known chart: without one,
 * the slot keeps no part and the default one applies once the chart is known (no forced first part in a duet). */
function checkedPick(spot: Spot, singer: Singer | null, voices: number | undefined) {
  if (!singer) return null;
  if (voices !== undefined && (singer.voice < 0 || singer.voice >= voices)) return false;
  if (spot.kind === "phone" && !isApiUser(singer.player)) return false;
  if (!users().some((user) => singerId(user) === singerId(singer.player))) return false;
  return { player: singer.player, voice: voices === undefined ? undefined : singer.voice };
}

/** Both TV and controller pick a known identity and a configured spot. No microphone or
 * player object supplied remotely ever makes it into a round. */
function assign(item: QueueItem, index: number, singer: Singer | null, from: "tv" | "phone" = "tv") {
  const spot = singerSpots()[index];
  if (!spot) return false;
  const voices = knownVoices(item);
  const pick = checkedPick(spot, singer, voices);
  if (pick === false) return false;
  return session.changeLineup(
    item.id,
    (lineup) => {
      // An explicit choice also acknowledges removed mics or players. Don't carry an invisible
      // former singer forever.
      const singers = resolveLineup(lineup, singerSpots(), users(), voiceLimit(lineup, voices));
      return assignSinger(seatedLineup(lineup, singers), index, spot, pick);
    },
    from,
  );
}

/** Seats `player` in an empty spot (their phone's when its mic is connected, else a wired one) or changes or
 * withdraws their own part. */
function seatSelf(lineup: Lineup, player: ApiUser, sing: boolean, voice: number | undefined, voices: number) {
  const spots = singerSpots();
  // Use the same vacancies the TV and phones show, but leave unrelated stale
  // slots in the draft so the host must still confirm a smaller lineup.
  const singers = resolveLineup(lineup, spots, users(), voices);
  const own = singers.findIndex((singer) => singer && singerId(singer.player) === singerId(player));
  if (!sing && own === -1) return;
  const free = (kind: "phone" | "wired") => spots.findIndex((spot, i) => spot.kind === kind && !singers[i]);
  let index = own;
  if (index === -1 && phoneMics.isConnected(player.id)) index = free("phone");
  if (index === -1) index = free("wired");
  const spot = spots[index];
  if (!spot) return;
  return assignSinger(lineup, index, spot, sing ? { player, voice } : null);
}

/** Guests can take only an empty spot or change/withdraw their own part. */
function volunteer(item: QueueItem, player: ApiUser, sing: boolean, voice: number) {
  const voices = knownVoices(item);
  if (voice < 0 || voice >= (voices ?? 4)) return false;
  return session.changeLineup(
    item.id,
    (lineup) => seatSelf(lineup, player, sing, voices === undefined ? undefined : voice, voiceLimit(lineup, voices)),
    "phone",
  );
}

/**
 * The singers a phone picked with a request, checked like `assign`: `picks` by spot (full control, `null` leaves the
 * spot on the remembered singers), `sing` seats the requester like `volunteer`. Only the picks are kept, added to those
 * of an earlier request for the song. Undefined when nothing was picked, false when a pick isn't valid. With no free
 * spot left, the song is still queued.
 */
function requestLineup(
  ref: SongRef,
  requester: ApiUser,
  picks: ({ player: string; voice?: number } | null)[] = [],
  sing = false,
): Lineup | undefined | false {
  if (!picks.some(Boolean) && !sing) return;
  const entry = libraryStore.resolve(ref);
  const voices = entry?.local ? voiceCount(entry.local) : undefined;
  const spots = singerSpots();
  const carry = session.remembered();
  let chosen: Lineup = session.requestFor(currentSongId(ref))?.lineup ?? [];
  for (const [index, choice] of picks.entries()) {
    if (!choice) continue;
    const spot = spots[index];
    const player = users().find((user) => singerId(user) === choice.player);
    if (!spot || !player) return false;
    const pick = checkedPick(spot, { player, voice: choice.voice ?? 0 }, voices);
    if (!pick) return false;
    if (choice.voice === undefined) pick.voice = undefined;
    chosen = assignSinger(chosen, index, spot, pick);
  }
  if (sing) {
    // A free spot is one neither picked nor taken by a remembered singer.
    const before = withCarry(chosen, carry);
    const after = seatSelf(before, requester, true, undefined, voiceLimit(before, voices));
    if (after) chosen = picksAfter(chosen, before, after);
  }
  return chosen.some(Boolean) ? chosen : undefined;
}

export const queueStore = {
  ...session,
  available,
  users,
  online,
  lineupFor,
  assign,
  volunteer,
  requestLineup,
  chart,
  load,
};
