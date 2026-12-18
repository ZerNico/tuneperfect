import { eventIterator, oc } from "@orpc/contract";
import * as v from "valibot";

import { ActResultSchema } from "./remote";

/** An independent surface, available even while the TV is playing a song. */
export const QUEUE_FEATURE = "song-queue";
/**
 * Games listing it take singers with a request (`singers`, `sing`), let full control change any queued row's singers
 * (`assign`, `reset`) and describe them per row. Older games drop the new request fields without a word, so phones
 * only offer the choice to games listing it.
 */
export const QUEUE_SINGERS_FEATURE = "queue-singers";
/** The longest search phones send, here and in the library. */
export const SEARCH_MAX_LENGTH = 120;
/** The most queued songs a state lists in `waiting`. */
export const QUEUE_WAITING_LIMIT = 2000;

const id = v.pipe(v.string(), v.minLength(1), v.maxLength(128));
const index = v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(3));
const song = v.object({
  /** Public library id: local hash or `usdb:<number>`. Never a filename. */
  songId: id,
  title: v.string(),
  artist: v.string(),
  /** A USDB song's cover image, loaded by the phone itself. Local covers come from `songs.cover`. */
  coverUrl: v.optional(v.pipe(v.string(), v.url())),
});
/** Singers per spot, at most one per spot. */
const spotList = <T extends v.GenericSchema>(item: T) => v.pipe(v.array(v.nullable(item)), v.maxLength(4));
const entry = v.object({
  ...song.entries,
  /** Identifies this occurrence, including repeats of the same song. */
  id,
  available: v.boolean(),
  requester: v.optional(v.string()),
  /**
   * Upcoming rows of games listing `QUEUE_SINGERS_FEATURE`: who sings, by spot (like `spots`). Ids only for full
   * control, the part only when the row's chart is known. Phones without full control get it only for `custom` rows.
   */
  singers: v.optional(spotList(v.object({ id: v.optional(id), name: v.string(), voice: v.optional(index) }))),
  /** The row has singers picked for it, rather than the usual ones. */
  custom: v.optional(v.boolean()),
  /** The parts' names, when the row's chart is known. */
  voices: v.optional(v.pipe(v.array(v.string()), v.maxLength(4))),
});
export const requestModeSchema = v.picklist(["open", "approval", "disabled"]);
export type RequestMode = v.InferOutput<typeof requestModeSchema>;

const state = v.object({
  full: v.boolean(),
  /** Effective policy for this peer. */
  requestMode: requestModeSchema,
  online: v.boolean(),
  count: v.number(),
  current: v.nullable(entry),
  /** The first rows of the queue only: a long one is cut (see `count`). */
  upcoming: v.array(entry),
  /**
   * Every full song waiting in the queue (no medleys), up to `QUEUE_WAITING_LIMIT`, sent only when `upcoming` is cut.
   * Lets the phone show "queued" for songs further down. Older games leave it out: then `upcoming` is all there is.
   */
  waiting: v.optional(v.pipe(v.array(id), v.maxLength(QUEUE_WAITING_LIMIT))),
  requests: v.array(entry),
  nextId: v.nullable(id),
  voices: v.array(v.string()),
  players: v.array(v.object({ id, name: v.string(), phone: v.boolean() })),
  spots: v.array(
    v.object({
      phone: v.boolean(),
      singer: v.nullable(
        v.object({
          id: v.optional(id),
          name: v.string(),
          voice: index,
          self: v.boolean(),
          offline: v.boolean(),
        }),
      ),
    }),
  ),
});
const action = v.variant("type", [
  v.object({
    type: v.literal("request"),
    songId: id,
    /** Full control: the singer for each spot, `null` for the usual one. Needs `QUEUE_SINGERS_FEATURE`. */
    singers: v.optional(spotList(v.object({ player: id, voice: v.optional(index) }))),
    /** Seats the requester like `volunteer`. Needs `QUEUE_SINGERS_FEATURE`. */
    sing: v.optional(v.boolean()),
  }),
  v.object({ type: v.literal("withdraw"), id }),
  v.object({ type: v.literal("volunteer"), id, sing: v.boolean(), voice: index }),
  /** The next row, or with `QUEUE_SINGERS_FEATURE` any upcoming one. */
  v.object({ type: v.literal("assign"), id, spot: index, player: v.nullable(id), voice: index }),
  /** Back to the usual singers. Needs `QUEUE_SINGERS_FEATURE`. */
  v.object({ type: v.literal("reset"), id }),
  v.object({ type: v.literal("review"), id, accept: v.boolean() }),
  v.object({ type: v.literal("move"), id, by: v.picklist([-1, 1]) }),
  v.object({ type: v.literal("remove"), id }),
]);

export type QueueState = v.InferOutput<typeof state>;
export type QueueAction = v.InferOutput<typeof action>;
export type QueueSong = v.InferOutput<typeof song>;
export type QueueEntry = v.InferOutput<typeof entry>;

export const queueContract = {
  watch: oc.output(eventIterator(state)),
  act: oc.input(action).output(ActResultSchema),
  /** A small page of matches, rather than shipping a second entire catalog on connect. */
  search: oc.input(v.object({ query: v.pipe(v.string(), v.maxLength(SEARCH_MAX_LENGTH)) })).output(v.array(song)),
};
