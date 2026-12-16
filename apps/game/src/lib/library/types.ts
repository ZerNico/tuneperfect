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
export type SongPool = "local" | "mixed" | "usdb" | "favorites" | "recent" | `playlist:${string}`;

/** Internal key only. Never send local paths to a phone or use them as a score hash. */
export function songKey(ref: SongRef) {
  return ref.source === "local" ? `local:${ref.txtPath}` : `usdb:${ref.songId}`;
}

export interface LibraryEntry extends SongLike {
  key: string;
  ref: SongRef;
  coverUrl: string | null;
  local?: LocalSong;
  online?: UsdbSearchEntry;
  voiceCount?: number;
}
