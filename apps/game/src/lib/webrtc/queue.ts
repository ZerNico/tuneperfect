import {
  type ActResult,
  QUEUE_WAITING_LIMIT,
  type QueueAction,
  type QueueSong,
  type QueueState,
} from "@tuneperfect/webrtc/contracts/game";

import { t } from "~/lib/i18n";
import { resolveSongId } from "~/lib/library/song-id";
import { songIdOf, type SongRef } from "~/lib/library/types";
import { phoneMics } from "~/lib/phone-mic";
import { singerSpots } from "~/lib/phone-mic/spots";
import { singerId } from "~/lib/queue/lineup";
import type { QueueItem } from "~/lib/queue/session";
import { roundSummary } from "~/lib/queue/summary";
import { NOT_ALLOWED, OK, STALE, UNAVAILABLE } from "~/lib/remote";
import { canControl, isMember, lobbyMember } from "~/lib/remote/access";
import { type Song, voiceCount } from "~/lib/ultrastar/song";
import { countFeature } from "~/lib/usage";
import { getVoiceName } from "~/lib/utils/song";
import { isApiUser } from "~/lib/utils/user";
import { watchState } from "~/lib/utils/watch-state";
import { phoneCover } from "~/lib/webrtc/cover";
import { libraryStore } from "~/stores/library";
import { lobbyStore } from "~/stores/lobby";
import { queueStore } from "~/stores/queue-state";

const summary = (ref: SongRef): QueueSong => ({
  songId: songIdOf(ref),
  title: ref.title,
  artist: ref.artist,
  ...phoneCover(libraryStore.resolve(ref)),
});
function row(item: QueueItem) {
  const cover = item.medley || !item.ref ? {} : phoneCover(libraryStore.resolve(item.ref));
  return {
    ...roundSummary(item),
    ...cover,
    id: item.id,
    requester: item.requester,
    available: queueStore.playable(item),
  };
}

/** Who sings an upcoming row, by spot. Phones without full control only learn about singers picked for it. */
function singersOf(item: QueueItem, full: boolean, spots: number) {
  if (!full && !item.lineup) return {};
  const song = queueStore.chart(item);
  const { singers } = queueStore.lineupFor(item, song);
  return {
    custom: !!item.lineup,
    singers: Array.from({ length: Math.min(spots, 4) }, (_, index) => {
      const singer = singers[index];
      // Phones without full control see who was picked, not the remembered singers in the other spots.
      if (!singer || (!full && item.picked && !item.lineup?.[index])) return null;
      return {
        ...(full ? { id: singerId(singer.player) } : {}),
        name: singer.player.username ?? t("lobby.unknownPlayer"),
        // Without a chart the part isn't decided yet.
        ...(song ? { voice: singer.voice } : {}),
      };
    }),
    ...(song ? { voices: voiceNames(song) } : {}),
  };
}
const voiceNames = (song: Song) => Array.from({ length: voiceCount(song) }, (_, index) => getVoiceName(song, index));

function stateFor(userId: string): QueueState {
  if (!isMember(userId))
    return {
      full: false,
      requestMode: "disabled",
      online: false,
      count: 0,
      current: null,
      upcoming: [],
      requests: [],
      nextId: null,
      voices: [],
      players: [],
      spots: [],
    };
  const full = canControl(userId);
  const { current, upcoming, requests } = queueStore.state();
  const next = queueStore.next();
  const song = next && queueStore.chart(next);
  const singers = next ? queueStore.lineupFor(next).singers : [];
  // Long playlists are managed on the TV. Don't resend thousands of rows for every singer change.
  const visible = upcoming.slice(0, 100);
  if (next && !visible.includes(next)) visible.push(next);
  const spots = singerSpots();
  // Past the cut, the phone still has to know which songs wait, or it offers them again: just their ids.
  const waiting =
    upcoming.length > visible.length
      ? [...new Set(upcoming.flatMap((item) => (item.medley ? [] : [roundSummary(item).songId])))].slice(
          0,
          QUEUE_WAITING_LIMIT,
        )
      : undefined;
  return {
    full,
    requestMode: full ? "open" : lobbyStore.requestMode(),
    online:
      libraryStore.status() === "ready" ||
      (libraryStore.status() === "syncing" && libraryStore.entries("usdb").length > 0),
    count: upcoming.length,
    current: current ? row(current) : null,
    upcoming: visible.map((item) => ({ ...row(item), ...singersOf(item, full, spots.length) })),
    ...(waiting ? { waiting } : {}),
    requests: requests.filter((request) => full || request.voters.some((voter) => voter.userId === userId)).map(row),
    nextId: next?.id ?? null,
    voices: song ? voiceNames(song) : [],
    players: full
      ? queueStore.users().map((user) => ({
          id: singerId(user),
          name: user.username ?? t("lobby.unknownPlayer"),
          phone: isApiUser(user),
        }))
      : [],
    spots: spots.map((spot, index) => {
      const singer = singers[index];
      const phone = spot.kind === "phone";
      return {
        phone,
        singer: singer
          ? {
              id: full ? singerId(singer.player) : undefined,
              name: singer.player.username ?? t("lobby.unknownPlayer"),
              voice: singer.voice,
              self: isApiUser(singer.player) && singer.player.id === userId,
              offline: phone && !phoneMics.isConnected(singer.player.id),
            }
          : null,
      };
    }),
  };
}

export function watchQueue(userId: string, signal?: AbortSignal) {
  // oxlint-disable-next-line solid/reactivity -- watchState tracks it in its own root
  return watchState(() => stateFor(userId), { signal });
}

export function searchQueue(userId: string, query: string) {
  if (!isMember(userId)) return [];
  return libraryStore
    .search("usdb", query.trim())
    .slice(0, 30)
    .filter(libraryStore.playable)
    .map((entry) => summary(entry.ref));
}

/** Never trust the phone's last view or let it choose the requesting/volunteering user. */
export function dispatchQueue(userId: string, action: QueueAction): ActResult {
  const user = lobbyMember(userId);
  if (!user) return NOT_ALLOWED;
  const result = (changed: boolean) => (changed ? OK : STALE);
  if (action.type === "request") {
    const mode = canControl(userId) ? "control" : lobbyStore.requestMode();
    if (mode === "disabled") return NOT_ALLOWED;
    const entry = resolveSongId(action.songId);
    if (!entry || !libraryStore.playable(entry) || songIdOf(entry.ref) !== action.songId) return UNAVAILABLE;
    // Only full control picks others. Anyone may sign themselves up.
    const lineup = queueStore.requestLineup(
      entry.ref,
      user,
      mode === "control" ? action.singers : undefined,
      action.sing,
    );
    if (lineup === false) return STALE;
    const requested = queueStore.request(user.id, user.username ?? t("lobby.unknownPlayer"), entry.ref, mode, lineup);
    if (requested) countFeature("song-request");
    return result(requested);
  }
  if (action.type === "withdraw") return result(queueStore.review(action.id, false, userId));
  const next = queueStore.nextNow();
  if (action.type === "volunteer")
    return result(!!next && action.id === next.id && queueStore.volunteer(next, user, action.sing, action.voice));
  if (!canControl(userId)) return NOT_ALLOWED;
  switch (action.type) {
    case "review":
      return result(queueStore.review(action.id, action.accept));
    case "remove":
      return result(queueStore.remove(action.id));
    case "move":
      return result(queueStore.move(action.id, action.by));
    case "assign": {
      const item = queueStore.state().upcoming.find((row) => row.id === action.id);
      // A medley's songs are only ever next.
      if (!item || (item.medley && item.id !== next?.id)) return STALE;
      const player = queueStore.users().find((user) => singerId(user) === action.player);
      if (action.player !== null && !player) return STALE;
      return result(queueStore.assign(item, action.spot, player ? { player, voice: action.voice } : null, "phone"));
    }
    case "reset":
      return result(queueStore.resetLineup(action.id));
  }
}
