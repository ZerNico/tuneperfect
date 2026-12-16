import type { UsdbSong } from "~/lib/ultrastar/song";

interface ChartRequest {
  version: number;
  promise: Promise<UsdbSong>;
}

/** Catalog rows are cheap, playable charts are not. Share pending and recently used charts
 * between browsing, the queue and party draws. Rejected requests are always retryable. */
export function createChartCache(fetch: (id: number) => Promise<UsdbSong>, capacity = 24, concurrency = 2) {
  const cached = new Map<number, ChartRequest>();
  const pending = new Map<number, ChartRequest>();
  const waiting: (() => void)[] = [];
  let busy = 0;

  async function request(id: number, current: () => boolean) {
    if (busy === concurrency) await new Promise<void>((resume) => waiting.push(resume));
    else busy++;
    try {
      if (!current()) throw new Error("Stale chart request");
      const song = await fetch(id);
      if (!current() || song.songId !== id) throw new Error("Stale chart response");
      if (!song.voices.length || !(song.audioYoutubeId || song.videoYoutubeId)) {
        throw new Error("Unplayable USDB chart");
      }
      return song;
    } finally {
      const next = waiting.shift();
      if (next) next();
      else busy--;
    }
  }

  function load(id: number, version: number) {
    const existing = cached.get(id);
    cached.delete(id);
    if (existing?.version === version) {
      cached.set(id, existing);
      return existing.promise;
    }
    const inFlight = pending.get(id);
    if (inFlight?.version === version) return inFlight.promise;

    // Don't evict queued requests to make room for a recent hit. Only resolved charts count
    // towards the LRU limit. Replacing an entry invalidates late replies, even after logout.
    const current = (): boolean => pending.get(id)?.promise === promise;
    const promise: Promise<UsdbSong> = Promise.resolve()
      .then(() => request(id, current))
      .then((song) => {
        if (!current()) throw new Error("Stale chart response");
        cached.set(id, { version, promise });
        if (cached.size > capacity) cached.delete(cached.keys().next().value!);
        return song;
      })
      .finally(() => {
        if (current()) pending.delete(id);
      });
    pending.set(id, { version, promise });
    return promise;
  }
  return {
    load,
    forget(id: number) {
      cached.delete(id);
      pending.delete(id);
    },
    clear() {
      cached.clear();
      pending.clear();
    },
  };
}
