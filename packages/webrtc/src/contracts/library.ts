import { eventIterator, oc } from "@orpc/contract";
import * as v from "valibot";

import { requestModeSchema } from "./queue";

/**
 * The TV's saved collections (favorites, recently played, playlists) and what full-control phones may change about
 * the evening's library and queue. Phones only call these when `ping` lists it. Like `queue.act`, an action type a
 * game doesn't know fails its input validation, so phones treat a failed `act` like a turned down one. Only add new
 * variants and optional fields.
 */
export const LIBRARY_FEATURE = "song-library";

/** The most songs a source sends. Longer lists are browsed on the TV. */
export const LIBRARY_SONG_LIMIT = 300;
/** The longest playlist name, the same as on the TV. */
export const PLAYLIST_NAME_MAX_LENGTH = 80;

const id = v.pipe(v.string(), v.minLength(1), v.maxLength(128));
/** `favorites`, `recent` or `playlist:<id>`. */
const sourceId = v.pipe(v.string(), v.minLength(1), v.maxLength(140));

const source = v.object({
  id: sourceId,
  kind: v.picklist(["favorites", "recent", "playlist"]),
  /** The playlist's name. Empty for favorites and recent: phones name those in their own language. */
  name: v.string(),
  count: v.number(),
});

const state = v.object({
  /** Whether this phone may change favorites, playlists, the request setting and start the queue. */
  full: v.boolean(),
  sources: v.array(source),
  /** Song ids (as in the queue) of the favorites, for full-control phones only. */
  favorites: v.array(id),
  /** The lobby's request setting, for full-control phones only (their own requests always go straight in). */
  requestMode: v.optional(requestModeSchema),
  /** The TV is on a screen where the queue can start now. */
  canStart: v.boolean(),
  /** The queue has enough local songs for a medley and the TV can start one now. */
  canMedley: v.boolean(),
});

const song = v.object({
  /** Public library id like the queue's: local hash or `usdb:<number>`. Never a filename. */
  songId: id,
  title: v.string(),
  artist: v.string(),
  /** False for songs on a missing drive, or USDB songs while USDB is offline. They can't be requested. */
  available: v.boolean(),
});

const songs = v.object({
  /** All songs in the source; `songs` holds at most `LIBRARY_SONG_LIMIT` of them. */
  count: v.number(),
  songs: v.array(song),
});

const playlistName = v.pipe(v.string(), v.maxLength(PLAYLIST_NAME_MAX_LENGTH * 2));

const action = v.variant("type", [
  // The desired state, so a second phone's tap can't undo the first one's.
  v.object({ type: v.literal("favorite"), songId: id, favorite: v.boolean() }),
  v.object({ type: v.literal("playlist.add"), playlist: id, songId: id }),
  v.object({ type: v.literal("playlist.remove"), playlist: id, songId: id }),
  /** Creates a playlist, with `songId` as its first song when given. */
  v.object({ type: v.literal("playlist.create"), name: playlistName, songId: v.optional(id) }),
  /** Appends the playlist's playable songs to the queue. */
  v.object({ type: v.literal("playlist.queue"), playlist: id }),
  v.object({ type: v.literal("queue.start"), medley: v.boolean() }),
  v.object({ type: v.literal("requests"), mode: requestModeSchema }),
]);

export const LibraryResultSchema = v.variant("ok", [
  v.object({
    ok: v.literal(true),
    /** `playlist.queue`: how many songs were added (songs already waiting are skipped). */
    added: v.optional(v.number()),
    /** `playlist.create`: the new playlist's id. */
    playlist: v.optional(id),
  }),
  v.object({
    ok: v.literal(false),
    /** `not-allowed`: no full control. `stale`: the song or playlist is gone. `unavailable`: can't be done now. */
    reason: v.picklist(["not-allowed", "stale", "unavailable"]),
  }),
]);

export type LibraryState = v.InferOutput<typeof state>;
export type LibrarySource = v.InferOutput<typeof source>;
export type LibrarySong = v.InferOutput<typeof song>;
export type LibrarySongs = v.InferOutput<typeof songs>;
export type LibraryAction = v.InferOutput<typeof action>;
export type LibraryResult = v.InferOutput<typeof LibraryResultSchema>;

export const libraryContract = {
  watch: oc.output(eventIterator(state)),
  /** A source's songs now and after every change. Null while the source doesn't exist (a deleted playlist). */
  songs: oc.input(v.object({ source: sourceId })).output(eventIterator(v.nullable(songs))),
  act: oc.input(action).output(LibraryResultSchema),
};
