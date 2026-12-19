import type { LibraryEntry, SongPool } from "~/lib/library/types";
import { isLocalSong, type LocalSong, type Song } from "~/lib/ultrastar/song";
import { withVoices } from "~/lib/ultrastar/song-voices";
import { toShuffled } from "~/lib/utils/array";

/** A game draws once, then uses this snapshot even if someone edits the playlist or changes the browser. */
export interface PartyPool {
  source: SongPool;
  songs: Song[];
}

export const versusDrawSize = (players: number, jokers: number) =>
  Math.min(20, Math.max(6, (players * (players - 1)) / 2 + 2 * jokers));

// A couple of spare songs for ties and playback failures, up to 27 on the largest board.
export const boardDrawSize = (size: number) => size * size + 2;

/** Cheap metadata checks only. The catalog doesn't know the number of voices until a chart is opened. */
export function partyCandidates(entries: LibraryEntry[], playable: (entry: LibraryEntry) => boolean) {
  const local: LocalSong[] = [];
  const online: LibraryEntry[] = [];
  const hashes = new Set<string>();
  const ids = new Set<number>();
  for (const entry of entries) {
    if ((entry.voiceCount != null && entry.voiceCount !== 1) || !playable(entry)) continue;
    if (entry.ref.source === "local") {
      // A local entry always carries its song and voice count, checked above.
      const song = entry.local!;
      if (!(song.audioUrl || song.videoUrl) || hashes.has(song.hash)) continue;
      hashes.add(song.hash);
      local.push(song);
    } else if (!ids.has(entry.ref.songId)) {
      ids.add(entry.ref.songId);
      online.push(entry);
    }
  }
  return { local, online };
}

function canDuel(song: Song) {
  if (!song.hash) return false;
  // partyCandidates checked local songs. A USDB chart's voices are only known once loaded.
  if (!isLocalSong(song) && (song.voices.length !== 1 || !(song.audioYoutubeId || song.videoYoutubeId))) return false;
  // Check only the sampled charts. Keep the packed version in the pool, like the rest of the library.
  const chart = isLocalSong(song) ? withVoices(song) : song;
  return chart.voices[0]?.phrases.some((phrase) =>
    phrase.notes.some((note) => note.type !== "Freestyle" && note.length > 0),
  );
}

/**
 * A tiny local library should still get a fair share of a mix with a huge catalog. Unused remote slots
 * fall back to local songs. Never scan through a catalog of bad charts or make a request per reel cover.
 */
export async function drawPartySongs(
  candidates: ReturnType<typeof partyCandidates>,
  count: number,
  load: (entry: LibraryEntry) => Promise<Song>,
  signal: AbortSignal,
  failed: string[] = [],
): Promise<Song[]> {
  const songs: Song[] = [];
  const seen = new Set(failed);
  const add = (song: Song) => {
    if (seen.has(song.hash) || !canDuel(song)) return;
    seen.add(song.hash);
    songs.push(song);
  };
  const local = toShuffled(candidates.local);
  const fillLocal = (limit: number) => {
    while (local.length && songs.length < limit) {
      const song = local.pop()!;
      try {
        add(song);
      } catch {
        // Bad packed notes should not prevent other charts being played.
      }
    }
  };
  fillLocal(Math.ceil(count / 2));
  const wanted = count - songs.length;
  // Allow a few misses, but a broken connection should not trigger dozens of retries.
  const online = toShuffled(candidates.online).slice(0, wanted + 6);
  let consecutiveErrors = 0;
  while (online.length && songs.length < count && !signal.aborted) {
    const batch = online.splice(0, Math.min(3, count - songs.length));
    const results = await Promise.allSettled(batch.map(load));
    if (signal.aborted) return [];
    for (const result of results) {
      if (result.status === "fulfilled") {
        consecutiveErrors = 0;
        add(result.value);
      } else {
        consecutiveErrors++;
      }
    }
    if (consecutiveErrors >= 6) break;
  }
  if (signal.aborted) return [];
  fillLocal(count);
  return songs;
}
