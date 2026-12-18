import * as v from "valibot";

import type { SongLike } from "~/hooks/use-song-filter";
import type { UsdbSearchEntry } from "~/lib/native/types.gen";
import type { LocalSong } from "~/lib/ultrastar/song";

// Keep display text even if the drive is unplugged or USDB hasn't loaded. Never save
// the playable object (packed notes, media URLs, etc.) into a collection.
const title = { title: v.string(), artist: v.string() };
export const songRefSchema = v.variant("source", [
  v.object({ ...title, source: v.literal("local"), txtPath: v.string(), hash: v.string() }),
  v.object({ ...title, source: v.literal("usdb"), songId: v.pipe(v.number(), v.integer(), v.minValue(0)) }),
]);
export type SongRef = v.InferOutput<typeof songRefSchema>;

export const playlistSchema = v.object({ id: v.string(), name: v.string(), songs: v.array(songRefSchema) });
export type Playlist = v.InferOutput<typeof playlistSchema>;
export const BUILT_IN_POOLS = ["local", "mixed", "usdb", "favorites", "recent"] as const;
export type SongPool = (typeof BUILT_IN_POOLS)[number] | `playlist:${string}`;

/** Internal key only. Never send local paths to a phone or use them as a score hash. */
export function songKey(ref: SongRef) {
  return ref.source === "local" ? `local:${ref.txtPath}` : `usdb:${ref.songId}`;
}

/** A song's public id, as phones and the queue know it: a local song's hash or `usdb:<number>`. Never a path. */
export const songIdOf = (ref: SongRef) => (ref.source === "local" ? ref.hash : `usdb:${ref.songId}`);

/** The song a public id (`songIdOf`) names: a USDB song or, for anything else, a local hash. */
export function parseSongId(id: string): { source: "usdb"; songId: number } | { source: "local"; hash: string } {
  const usdb = /^usdb:(\d{1,10})$/.exec(id);
  return usdb ? { source: "usdb", songId: Number(usdb[1]) } : { source: "local", hash: id };
}

export interface LibraryEntry extends SongLike {
  key: string;
  ref: SongRef;
  coverUrl: string | null;
  local?: LocalSong;
  online?: UsdbSearchEntry;
  voiceCount?: number;
}
