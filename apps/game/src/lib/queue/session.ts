import { createSignal } from "solid-js";

import { songIdOf, type SongRef } from "~/lib/library/types";
import { reordered } from "~/lib/utils/array";

import { carriedLineup, type Lineup } from "./lineup";

/** Carry the exact editor location through singer selection and every song of a set. */
export type PlaylistOrigin = { to: "/sing/playlists"; search: { id?: string; from?: "settings" } };
export type QueueOrigin = "/sing" | PlaylistOrigin;
interface Occurrence {
  id: string;
  lineup?: Lineup;
  /** Singers picked from phones before the TV confirmed them. They play this song only and
   * don't become the singers remembered for the next songs. */
  phoneLineup?: boolean;
  requester?: string;
  /** Private accounting for guest submissions, never part of a phone's queue row. */
  requestedBy?: string;
}
type Single = Occurrence & { ref: SongRef; medley?: never };
/** A medley exists only while choosing singers or playing. Keep the original occurrences
 * so Back or a failed start puts the exact same songs back, not new copies. */
interface Medley extends Occurrence {
  ref?: never;
  medley: { song: Single; index: number }[];
}
export type QueueItem = Single | Medley;
interface Request extends Single {
  voters: { userId: string; name: string }[];
  songId: string;
}
/** A new row: singers picked on a phone play this song only, like `changeLineup` from a phone. */
const withLineup = (row: Single, lineup: Lineup | undefined): Single =>
  lineup ? { ...row, lineup, phoneLineup: true } : row;
const withVoters = (request: Request, voters: Request["voters"]): Request => ({
  ...request,
  voters,
  requester: voters.map((voter) => voter.name).join(", "),
});
interface Session {
  name?: string;
  returnTo: QueueOrigin;
  upcoming: QueueItem[];
  current?: QueueItem & { originalIndex: number };
  carry: Lineup;
  requests: Request[];
}

const item = (ref: SongRef): Single => ({ id: crypto.randomUUID(), ref: { ...ref } });
const empty = (): Session => ({ upcoming: [], returnTo: "/sing", carry: [], requests: [] });

/** A throwaway copy of the running order, never the saved playlist. Each change targets an
 * occurrence, not a row number: phones may still show an earlier order. `songId` tells whether two
 * references are the same song (the queue's store gives the library's current id, so an edited
 * local song with a new hash is still the song that waits). */
export function createQueueSession(available: (ref: SongRef) => boolean, songId: (ref: SongRef) => string = songIdOf) {
  // Actions also need the latest state before Solid flushes, e.g. two phones taking a vacant spot.
  let latest = empty();
  const [state, setState] = createSignal(latest);
  function update(patch: Partial<Session>) {
    const next = { ...latest, ...patch };
    // Removing the last upcoming song ends an idle session just like finishing its last round.
    // Requests and the singers to prefill belong to the evening, not to the playlist.
    latest = next.current || next.upcoming.length ? next : { ...empty(), requests: next.requests, carry: next.carry };
    setState(latest);
    return true;
  }
  const playable = (entry: QueueItem) =>
    entry.medley ? entry.medley.every(({ song }) => available(song.ref)) : available(entry.ref);
  const first = (session: Session) => session.upcoming.find(playable);
  const eligible = (row: QueueItem): row is Single =>
    row.ref?.source === "local" && row.requester === undefined && !row.lineup?.some(Boolean) && available(row.ref);
  const medleySongs = () => state().upcoming.filter(eligible);

  // Reserve only the songs the host saw. A phone may have added a request, signed up
  // or changed the order during confirmation. Never fold a different lineup into the mix.
  function stageMedley(songs: Single[]) {
    if (songs.length < 2 || latest.current || latest.upcoming[0]?.medley) return;
    const medley: Medley["medley"] = [];
    const remaining: QueueItem[] = [];
    for (const [index, song] of latest.upcoming.entries()) {
      if (eligible(song)) {
        if (song.id !== songs[medley.length]?.id) return;
        medley.push({ song, index });
      } else remaining.push(song);
    }
    if (medley.length !== songs.length) return;
    const staged: Medley = { id: crypto.randomUUID(), medley };
    update({ upcoming: [staged, ...remaining] });
    return staged;
  }
  function restore(entry: Medley, remaining: QueueItem[]) {
    const order = [...remaining];
    for (const { song, index } of entry.medley) order.splice(index, 0, song);
    return order;
  }
  function cancelMedley(id: string) {
    const staged = latest.upcoming[0];
    if (!staged?.medley || staged.id !== id) return false;
    return update({ upcoming: restore(staged, latest.upcoming.slice(1)) });
  }
  const next = () => first(state());
  /** Full songs waiting in the queue. A medley excerpt doesn't count, like for phone requests. */
  const waiting = (session: Session) =>
    new Set(session.upcoming.flatMap((row) => (row.ref && !row.medley ? [songId(row.ref)] : [])));
  /** Whether a song is already waiting. The one playing now can be queued again for later. */
  const queued = (ref: SongRef) => waiting(state()).has(songId(ref));
  function unique(refs: SongRef[], seen: Set<string>) {
    return refs.filter((ref) => {
      const id = songId(ref);
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  }
  /** Appends the songs that aren't waiting yet, in order, and returns them. Adding a requested song
   * fulfils its request, like a direct add from a phone. */
  function append(refs: SongRef[]) {
    const fulfilled = new Set<Request>();
    const added = unique(refs, waiting(latest)).map((ref) => {
      const id = songId(ref);
      const request = latest.requests.find((row) => row.songId === id);
      if (!request) return item(ref);
      fulfilled.add(request);
      return withLineup({ ...item(ref), requester: request.requester }, request.lineup);
    });
    if (added.length)
      update({
        upcoming: [...latest.upcoming, ...added],
        requests: fulfilled.size ? latest.requests.filter((row) => !fulfilled.has(row)) : latest.requests,
      });
    return added;
  }
  function begin(name: string, refs: SongRef[], returnTo: QueueOrigin) {
    latest = {
      ...empty(),
      name,
      returnTo,
      upcoming: unique(refs, new Set()).map(item),
      requests: latest.requests,
      carry: latest.carry,
    };
    setState(latest);
    return first(latest);
  }
  function edit(id: string, change: (rows: QueueItem[], index: number) => void) {
    const index = latest.upcoming.findIndex((entry) => entry.id === id);
    if (index < 0) return false;
    const upcoming = [...latest.upcoming];
    change(upcoming, index);
    return update({ upcoming });
  }
  const remove = (id: string) => cancelMedley(id) || edit(id, (rows, index) => rows.splice(index, 1));
  /** Refuses a song already waiting elsewhere, so the swap never creates a duplicate. */
  function replace(id: string, ref: SongRef) {
    const target = songId(ref);
    if (latest.upcoming.some((row) => row.id !== id && row.ref && songId(row.ref) === target)) return false;
    return edit(id, (rows, index) => {
      const { requester, requestedBy } = rows[index]!;
      rows[index] = { ...item(ref), requester, requestedBy };
    });
  }
  function moveTo(id: string, index: number) {
    const from = latest.upcoming.findIndex((entry) => entry.id === id);
    if (latest.upcoming[0]?.medley && (from === 0 || index === 0)) return false;
    const upcoming = reordered(latest.upcoming, from, index);
    return upcoming !== latest.upcoming && update({ upcoming });
  }
  function move(id: string, by: -1 | 1) {
    const index = latest.upcoming.findIndex((entry) => entry.id === id);
    return moveTo(id, index + by);
  }
  /** Any upcoming row's singers. Rows without their own sing the remembered ones. */
  function changeLineup(id: string, change: (lineup: Lineup) => Lineup | undefined, from: "tv" | "phone" = "tv") {
    const entry = latest.upcoming.find((row) => row.id === id);
    if (!entry) return false;
    const lineup = change(entry.lineup ?? latest.carry);
    if (!lineup) return false;
    return edit(id, (rows, index) => {
      rows[index] = { ...entry, lineup, phoneLineup: from === "phone" ? entry.phoneLineup !== false : false };
    });
  }
  /** Commit only when a validated round is actually starting. Failed loads and cancelling
   * singer selection leave the order alone. Unavailable songs stay editable. */
  function play(id: string, lineup: Lineup) {
    const entry = first(latest);
    if (entry?.id !== id) return false;
    return update({
      current: { ...entry, lineup, originalIndex: latest.upcoming.indexOf(entry) },
      // Singers chosen on phones for this one song don't replace the TV's usual singers.
      carry: entry.phoneLineup ? latest.carry : carriedLineup(lineup),
      upcoming: latest.upcoming.filter((row) => row.id !== id),
    });
  }
  /** Back to the remembered singers. */
  function resetLineup(id: string) {
    const entry = latest.upcoming.find((row) => row.id === id);
    if (!entry?.lineup) return false;
    return edit(id, (rows, index) => {
      rows[index] = { ...entry, lineup: undefined, phoneLineup: undefined };
    });
  }
  /** The singers to prefill next time, e.g. after a round started outside the queue. */
  function remember(lineup: Lineup) {
    return update({ carry: carriedLineup(lineup) });
  }
  function leave(id: string, retry = false) {
    const current = latest.current;
    if (current?.id !== id) return;
    if (retry) {
      const { originalIndex, ...item } = current;
      const upcoming = item.medley ? restore(item, latest.upcoming) : [...latest.upcoming];
      if (!item.medley) upcoming.splice(originalIndex, 0, item);
      update({ current: undefined, upcoming });
    } else update({ current: undefined });
  }
  /** `lineup`: the singers picked with the request. A request someone else made first keeps its own. */
  function request(
    userId: string,
    requester: string,
    ref: SongRef,
    mode: "open" | "approval" | "control",
    lineup?: Lineup,
  ) {
    const id = songId(ref);
    // The phone sees only the first page. Check the whole live order, including simultaneous taps.
    // A medley excerpt doesn't fulfil a request for the full song. Like on the TV, the song
    // playing now can be requested again for later.
    let direct = 0;
    let mine = 0;
    for (const row of latest.upcoming) {
      if (row.ref && songId(row.ref) === id) return false;
      if (row.requestedBy) direct++;
      if (row.requestedBy === userId) mine++;
    }
    const existing = latest.requests.find((row) => row.songId === id);
    if (mode !== "control") {
      for (const row of latest.requests) {
        if (row.voters.some((voter) => voter.userId === userId)) mine++;
      }
      if (mine >= 5 || (!existing && direct + latest.requests.length >= 50)) return false;
    }
    if (mode !== "approval") {
      // A direct add of an already requested song fulfils that request, not the rest of the backlog.
      const entry = withLineup(
        {
          ...item(ref),
          requester: existing?.requester ?? requester,
          requestedBy: mode === "open" ? userId : undefined,
        },
        lineup ?? existing?.lineup,
      );
      return update({
        upcoming: [...latest.upcoming, entry],
        requests: existing ? latest.requests.filter((row) => row !== existing) : latest.requests,
      });
    }
    const voter = { userId, name: requester };
    if (existing?.voters.some((v) => v.userId === userId)) return false;
    if (existing) {
      const voted = withVoters(existing, [...existing.voters, voter]);
      return update({ requests: latest.requests.map((row) => (row === existing ? voted : row)) });
    }
    return update({
      requests: [...latest.requests, { ...withLineup(item(ref), lineup), voters: [voter], requester, songId: id }],
    });
  }
  function review(id: string, accept: boolean, withdrawAs?: string) {
    const request = latest.requests.find((row) => row.id === id);
    if (!request) return false;
    if (withdrawAs !== undefined) {
      const voters = request.voters.filter((voter) => voter.userId !== withdrawAs);
      if (accept || voters.length === request.voters.length) return false;
      if (voters.length)
        return update({
          requests: latest.requests.map((row) => (row === request ? withVoters(request, voters) : row)),
        });
    }
    // Accepting a song that already waits (e.g. added on the TV meanwhile) only clears the request.
    const add = accept && !waiting(latest).has(request.songId);
    if (add && !available(request.ref)) return false;
    return update({
      requests: latest.requests.filter((row) => row.id !== id),
      upcoming: add
        ? [...latest.upcoming, withLineup({ ...item(request.ref), requester: request.requester }, request.lineup)]
        : latest.upcoming,
    });
  }
  return {
    state,
    next,
    playable,
    medleySongs,
    stageMedley,
    cancelMedley,
    begin,
    remove,
    replace,
    move,
    moveTo,
    changeLineup,
    resetLineup,
    remember,
    play,
    leave,
    request,
    review,
    /** The new item's id, or undefined when the song is already waiting. */
    add: (ref: SongRef) => append([ref])[0]?.id,
    queued,
    /** How many of `refs` were added. Songs already waiting are skipped. */
    addMany: (refs: SongRef[]) => append(refs).length,
    count: () => state().upcoming.length,
    requestCount: () => state().requests.length,
    clearRequests: () => latest.requests.length > 0 && update({ requests: [] }),
  };
}
