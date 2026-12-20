import { createSignal } from "solid-js";

import { songIdOf, type SongRef } from "~/lib/library/types";
import { reordered } from "~/lib/utils/array";

import { carriedLineup, type Lineup, withCarry } from "./lineup";

/** Carry the exact editor location through singer selection and every song of a set. */
export type PlaylistOrigin = { to: "/sing/playlists"; search: { id?: string; from?: "settings" } };
export type QueueOrigin = "/sing" | PlaylistOrigin;
interface Occurrence {
  id: string;
  lineup?: Lineup;
  /** Singers picked from phones before the TV confirmed them. They play this song only and
   * don't become the singers remembered for the next songs. */
  phoneLineup?: boolean;
  /** `lineup` holds only the singers picked on a phone: the other spots get the remembered singers when it plays. */
  picked?: boolean;
  requester?: string;
  /** One guest slot per song, charged once to each direct requester. Never sent to phones. */
  requestedBy?: string[];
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
const withPicks = (row: Single, picks: Lineup | undefined): Single =>
  picks?.some(Boolean) ? { ...row, lineup: picks, phoneLineup: true, picked: true } : row;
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
  /** A phone can request a full song while it's playing or reserved for a medley. On rollback
   * keep the original occurrence and singers, but credit the later request on that same row. */
  function restore(entries: Medley["medley"], remaining: QueueItem[]) {
    const originals = new Map<string, { song: Single; index: number }>();
    let skipped = 0;
    for (const { song, index } of entries) {
      const key = songId(song.ref);
      // A library edit can make two reserved songs resolve to the same song. Keep the first.
      if (originals.has(key)) skipped++;
      else originals.set(key, { song, index: index - skipped });
    }
    const order: QueueItem[] = [];
    for (const row of remaining) {
      const match = row.ref && originals.get(songId(row.ref));
      if (!match) order.push(row);
      else if (row.requester !== undefined) {
        // Request labels can already represent several voters. Usernames cannot contain commas.
        const names = new Set([match.song.requester, row.requester].flatMap((label) => label?.split(", ") ?? []));
        const guests = new Set([...(match.song.requestedBy ?? []), ...(row.requestedBy ?? [])]);
        match.song = {
          ...match.song,
          requester: [...names].join(", "),
          requestedBy: guests.size ? [...guests] : undefined,
        };
      }
    }
    for (const { song, index } of originals.values()) order.splice(index, 0, song);
    return order;
  }
  function cancelMedley(id: string) {
    const staged = latest.upcoming[0];
    if (!staged?.medley || staged.id !== id) return false;
    return update({ upcoming: restore(staged.medley, latest.upcoming.slice(1)) });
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
      return withPicks({ ...item(ref), requester: request.requester }, request.lineup);
    });
    if (added.length)
      update({
        upcoming: [...latest.upcoming, ...added],
        requests: fulfilled.size ? latest.requests.filter((row) => !fulfilled.has(row)) : latest.requests,
      });
    return added;
  }
  // The queue the last new session replaced. Only put back while that session is untouched.
  let replaced: { before: Session; upcoming: QueueItem[] } | undefined;
  function begin(name: string, refs: SongRef[], returnTo: QueueOrigin) {
    const upcoming = unique(refs, new Set()).map(item);
    replaced = { before: latest, upcoming };
    latest = { ...empty(), name, returnTo, upcoming, requests: latest.requests, carry: latest.carry };
    setState(latest);
    return first(latest);
  }
  /** Back while the first song of a new session loads: the queue as it was before, unless something changed it since
   * (e.g. a phone added a song). Requests and the remembered singers stay as they are now. */
  function cancelBegin() {
    const begun = replaced;
    replaced = undefined;
    if (!begun || latest.upcoming !== begun.upcoming || latest.current) return false;
    latest = { ...begun.before, requests: latest.requests, carry: latest.carry };
    setState(latest);
    return true;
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
      const { requester, requestedBy, lineup, phoneLineup, picked } = rows[index]!;
      // The same singers, in the parts the other version has.
      const singers = lineup && { lineup: carriedLineup(lineup), phoneLineup, picked };
      rows[index] = { ...item(ref), requester, requestedBy, ...singers };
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
  /** The live request for a song, before Solid flushes (two phones may ask at once). */
  const requestFor = (id: string) => latest.requests.find((row) => row.songId === id);
  /** The remembered singers, before Solid flushes. */
  const remembered = () => latest.carry;
  /** Who sings a row: its own singers, the remembered ones in the spots nobody picked, or just the remembered ones. */
  function lineupOf(entry: QueueItem, carry = latest.carry) {
    if (!entry.lineup) return carry;
    return entry.picked ? withCarry(entry.lineup, carry) : entry.lineup;
  }
  /** Any upcoming row's singers. A change sets the whole lineup as shown: "No singer" means nobody, not the
   * remembered one. Reset goes back to the remembered singers. */
  function changeLineup(id: string, change: (lineup: Lineup) => Lineup | undefined, from: "tv" | "phone" = "tv") {
    const entry = latest.upcoming.find((row) => row.id === id);
    if (!entry) return false;
    const lineup = change(lineupOf(entry));
    if (!lineup) return false;
    return edit(id, (rows, index) => {
      rows[index] = {
        ...entry,
        lineup,
        phoneLineup: from === "phone" ? entry.phoneLineup !== false : false,
        picked: undefined,
      };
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
      rows[index] = { ...entry, lineup: undefined, phoneLineup: undefined, picked: undefined };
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
      const entries = item.medley ?? [{ song: item, index: originalIndex }];
      update({ current: undefined, upcoming: restore(entries, latest.upcoming) });
    } else update({ current: undefined });
  }
  /** `picks`: the singers picked with the request, including those of an earlier request for the song. */
  function request(
    userId: string,
    requester: string,
    ref: SongRef,
    mode: "open" | "approval" | "control",
    picks?: Lineup,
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
      if (row.requestedBy?.includes(userId)) mine++;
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
      const entry = withPicks(
        {
          ...item(ref),
          requester: existing?.requester ?? requester,
          requestedBy: mode === "open" ? [userId] : undefined,
        },
        picks ?? existing?.lineup,
      );
      return update({
        upcoming: [...latest.upcoming, entry],
        requests: existing ? latest.requests.filter((row) => row !== existing) : latest.requests,
      });
    }
    const voter = { userId, name: requester };
    if (existing?.voters.some((v) => v.userId === userId)) return false;
    if (existing) {
      const voted = withVoters(picks ? (withPicks(existing, picks) as Request) : existing, [...existing.voters, voter]);
      return update({ requests: latest.requests.map((row) => (row === existing ? voted : row)) });
    }
    return update({
      requests: [...latest.requests, { ...withPicks(item(ref), picks), voters: [voter], requester, songId: id }],
    });
  }
  function review(id: string, accept: boolean, withdrawAs?: string) {
    const request = latest.requests.find((row) => row.id === id);
    if (!request) return false;
    if (withdrawAs !== undefined) {
      const voters = request.voters.filter((voter) => voter.userId !== withdrawAs);
      if (accept || voters.length === request.voters.length) return false;
      if (voters.length) {
        // Whoever withdraws doesn't sing it either.
        const lineup = request.lineup?.map((slot) => (slot?.id === `user:${withdrawAs}` ? undefined : slot));
        const rest = { ...request, lineup: lineup?.some(Boolean) ? lineup : undefined };
        return update({
          requests: latest.requests.map((row) => (row === request ? withVoters(rest, voters) : row)),
        });
      }
    }
    // Accepting a song that already waits (e.g. added on the TV meanwhile) only clears the request.
    const add = accept && !waiting(latest).has(request.songId);
    if (add && !available(request.ref)) return false;
    return update({
      requests: latest.requests.filter((row) => row.id !== id),
      upcoming: add
        ? [...latest.upcoming, withPicks({ ...item(request.ref), requester: request.requester }, request.lineup)]
        : latest.upcoming,
    });
  }
  return {
    state,
    next,
    /** For commands that must check the queue again before Solid publishes the latest edits. */
    nextNow: () => first(latest),
    playable,
    medleySongs,
    stageMedley,
    cancelMedley,
    begin,
    cancelBegin,
    remove,
    replace,
    move,
    moveTo,
    lineupOf,
    requestFor,
    remembered,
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
