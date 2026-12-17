import { useQuery } from "@tanstack/solid-query";
import { type Accessor, createEffect, createMemo, createSignal, onSettled, snapshot } from "solid-js";

import { t } from "~/lib/i18n";
import type { LibraryEntry, SongRef } from "~/lib/library/types";
import { phoneMics } from "~/lib/phone-mic";
import { singerSpots, spotSelection } from "~/lib/phone-mic/spots";
import { lobbyQueryOptions, queryDataOr } from "~/lib/queries";
import { assignSinger, resolveLineup, type Singer, singerId } from "~/lib/queue/lineup";
import { createQueueSession, type QueueItem, queueSongId } from "~/lib/queue/session";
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
const session = createQueueSession(available, (ref) => queueSongId(libraryStore.resolve(ref)?.ref ?? ref));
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
  const query = useQuery(() => ({ ...lobbyQueryOptions(), enabled: needsRoster() }));
  const members = createMemo(() => {
    if (!needsRoster()) return [];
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

function lineupFor(item: QueueItem, song = chart(item)) {
  const lineup = item.lineup ?? session.state().carry;
  const spots = singerSpots();
  const singers = resolveLineup(lineup, spots, users(), song && !item.medley ? voiceCount(song) : 1);
  const players = singers.flatMap((singer, index) => {
    const spot = spots[index];
    const player = spot && singer && spotSelection(spot, singer.player, singer.voice);
    return player ? [player] : [];
  });
  return { singers, lineup, players };
}

/** Both TV and controller pick a known identity and a configured spot. No microphone or
 * player object supplied remotely ever makes it into a round. */
function assign(item: QueueItem, index: number, singer: Singer | null, from: "tv" | "phone" = "tv") {
  const spot = singerSpots()[index];
  if (!spot) return false;
  const song = chart(item);
  const voices = song ? voiceCount(song) : 1;
  if (singer) {
    if (singer.voice < 0 || singer.voice >= voices) return false;
    if (spot.kind === "phone" && !isApiUser(singer.player)) return false;
    if (!users().some((user) => singerId(user) === singerId(singer.player))) return false;
  }
  return session.changeLineup(
    item.id,
    (lineup) => {
      // An explicit choice also acknowledges removed mics or players. Don't carry an invisible
      // former singer forever.
      const singers = resolveLineup(lineup, singerSpots(), users(), voices);
      return assignSinger(
        lineup.map((slot, i) => singers[i] && slot),
        index,
        spot,
        singer,
      );
    },
    from,
  );
}

/** Guests can take only an empty spot or change/withdraw their own part. */
function volunteer(item: QueueItem, player: ApiUser, sing: boolean, voice: number) {
  const song = chart(item);
  const voices = song ? voiceCount(song) : 1;
  if (voice < 0 || voice >= voices) return false;
  const spots = singerSpots();
  return session.changeLineup(
    item.id,
    (lineup) => {
      // Use the same vacancies the TV and phones show, but leave unrelated stale
      // slots in the draft so the host must still confirm a smaller lineup.
      const singers = resolveLineup(lineup, spots, users(), voices);
      const own = singers.findIndex((singer) => singer && singerId(singer.player) === singerId(player));
      if (!sing && own === -1) return;
      const phone =
        phoneMics.isConnected(player.id) && spots.findIndex((spot, i) => spot.kind === "phone" && !singers[i]);
      const index =
        own !== -1
          ? own
          : phone !== false && phone !== -1
            ? phone
            : spots.findIndex((spot, i) => spot.kind === "wired" && !singers[i]);
      const spot = spots[index];
      if (!spot) return;
      return assignSinger(lineup, index, spot, sing ? { player, voice } : null);
    },
    "phone",
  );
}

export const queueStore = { ...session, available, users, online, lineupFor, assign, volunteer, chart, load };
