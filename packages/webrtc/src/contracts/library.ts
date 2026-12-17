import { eventIterator, oc } from "@orpc/contract";
import * as v from "valibot";

import { requestModeSchema, SEARCH_MAX_LENGTH } from "./queue";

/**
 * The TV's saved collections (favorites, recently played, playlists) and what full-control phones may change about
 * the evening's library and queue. Phones only call these when `ping` lists it. Like `queue.act`, an action type a
 * game doesn't know fails its input validation, so phones treat a failed `act` like a turned down one. Only add new
 * variants and optional fields.
 */
export const LIBRARY_FEATURE = "song-library";

/** The longest playlist name, the same as on the TV. */
export const PLAYLIST_NAME_MAX_LENGTH = 80;
/** The most songs one `page` sends. */
export const LIBRARY_PAGE_LIMIT = 50;
/** The longest search text a `page` takes, the same as `queue.search`. */
export const LIBRARY_QUERY_MAX_LENGTH = SEARCH_MAX_LENGTH;
/** The longest sort id a `page` takes. Games list the ones a source has on its first page. */
export const LIBRARY_SORT_MAX_LENGTH = 32;
/** The filters a `page` takes, as in the TV's song select. */
export const LIBRARY_FILTER_IDS = ["type", "decade", "genre", "language", "edition"] as const;
/** The longest filter value a `page` takes. */
export const LIBRARY_FILTER_MAX_LENGTH = 200;

const id = v.pipe(v.string(), v.minLength(1), v.maxLength(128));
const PLAYLIST_PREFIX = "playlist:";
/** The source id of a playlist, as phones and the TV's song select name it. */
export const playlistSource = (id: string) => `${PLAYLIST_PREFIX}${id}`;
/** The playlist a source id names, or undefined for any other source. */
export const playlistIdOf = (source: string) =>
  source.startsWith(PLAYLIST_PREFIX) ? source.slice(PLAYLIST_PREFIX.length) : undefined;

/** `local`, `usdb`, `mixed`, `favorites`, `recent` or `playlist:<id>`. */
const sourceId = v.pipe(v.string(), v.minLength(1), v.maxLength(140));

const filterText = v.pipe(v.string(), v.minLength(1), v.maxLength(LIBRARY_FILTER_MAX_LENGTH));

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
  /** The release year, when the song has one. */
  year: v.optional(v.number()),
  /** A USDB song's cover image, loaded by the phone itself. Local covers come from `songs.cover`. */
  coverUrl: v.optional(v.pipe(v.string(), v.url())),
});

const page = v.object({
  /** Any source the TV's song select has. One it doesn't know (a deleted playlist) has no songs. */
  source: sourceId,
  /** Search text; empty browses the whole catalog. */
  query: v.pipe(v.string(), v.maxLength(LIBRARY_QUERY_MAX_LENGTH)),
  offset: v.pipe(v.number(), v.integer(), v.minValue(0)),
  limit: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(LIBRARY_PAGE_LIMIT)),
  /** One of the source's `sorts`. Without it, or one it doesn't have, the source's default (a playlist's own order). */
  sort: v.optional(v.pipe(v.string(), v.maxLength(LIBRARY_SORT_MAX_LENGTH))),
  /** Each filter's value as in `fields` (left out while it's off). A value no song has matches nothing. */
  filters: v.optional(
    v.object({
      type: v.optional(v.picklist(["solo", "duet"])),
      decade: v.optional(v.pipe(v.string(), v.regex(/^\d{1,4}$/))),
      genre: v.optional(filterText),
      language: v.optional(filterText),
      edition: v.optional(filterText),
    }),
  ),
});

const option = v.object({ value: v.string(), label: v.string() });

const pageResult = v.object({
  /** All songs that match, after the filters, so phones know whether there's another page. */
  total: v.number(),
  songs: v.array(song),
  /** On the first page (`offset` 0): the sort used, and the ones the source has (its default first). */
  sort: v.optional(v.string()),
  sorts: v.optional(v.array(option)),
  /**
   * On the first page: the filters the source offers with their values and the one picked (null while it's off),
   * labelled in the TV's language like the sorts.
   */
  fields: v.optional(
    v.array(
      v.object({
        id: v.picklist(LIBRARY_FILTER_IDS),
        label: v.string(),
        value: v.nullable(v.string()),
        options: v.array(option),
      }),
    ),
  ),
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
export type LibraryPage = v.InferOutput<typeof page>;
export type LibraryPageResult = v.InferOutput<typeof pageResult>;
export type LibraryFilterId = (typeof LIBRARY_FILTER_IDS)[number];
export type LibraryPageFilters = NonNullable<LibraryPage["filters"]>;
export type LibraryFilterField = NonNullable<LibraryPageResult["fields"]>[number];
export type LibraryOption = v.InferOutput<typeof option>;
export type LibraryAction = v.InferOutput<typeof action>;
export type LibraryResult = v.InferOutput<typeof LibraryResultSchema>;

export const libraryContract = {
  watch: oc.output(eventIterator(state)),
  act: oc.input(action).output(LibraryResultSchema),
  /** One page of a source, searched, filtered and sorted like on the TV, for phones that scroll through it. */
  page: oc.input(page).output(pageResult),
};
