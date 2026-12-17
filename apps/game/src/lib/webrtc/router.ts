import { implement } from "@orpc/server";
import {
  CONTROL_CHANNEL_FEATURE,
  gameContract,
  LIBRARY_FEATURE,
  PHONE_MIC_FEATURE,
  PHONE_TIMING_FEATURE,
  QUEUE_FEATURE,
  REMOTE_FEATURE,
  type SongSummary,
} from "@tuneperfect/webrtc/contracts/game";

import { phoneMics, watchPhoneMic } from "~/lib/phone-mic";
import { dispatchRemote, watchRemote } from "~/lib/remote";
import type { LocalSong } from "~/lib/ultrastar/song";

import { songsStore } from "../../stores/songs";
import { coverThumbnail } from "./cover-thumbnail";
import { dispatchLibrary, pageLibrary, watchLibrary, watchLibrarySongs } from "./library";
import { dispatchQueue, searchQueue, watchQueue } from "./queue";

export interface GameRouterContext {
  userId: string;
}

const os = implement(gameContract).$context<GameRouterContext>();

/**
 * The song list as phones see it, built once per library: it's the whole library, and phones
 * ask again after reconnecting. Each library gets its own version, so phones can tell whether
 * the list they have is still current (see `ping`).
 */
let library: { songs: LocalSong[]; version: string; summaries: SongSummary[] } | undefined;
const currentLibrary = () => {
  const songs = songsStore.songs();
  if (library?.songs !== songs) {
    library = {
      songs,
      version: crypto.randomUUID(),
      summaries: songs.map((song) => ({
        hash: song.hash,
        title: song.title,
        artist: song.artist,
        year: song.year,
        addedAt: song.createdAt,
      })),
    };
  }
  return library;
};

export const gameRouter = os.router({
  ping: os.ping.handler(async () => ({
    timestamp: Date.now(),
    libraryVersion: currentLibrary().version,
    features: [
      REMOTE_FEATURE,
      CONTROL_CHANNEL_FEATURE,
      PHONE_MIC_FEATURE,
      PHONE_TIMING_FEATURE,
      QUEUE_FEATURE,
      LIBRARY_FEATURE,
    ],
  })),

  songs: {
    list: os.songs.list.handler(async () => currentLibrary().summaries),
    cover: os.songs.cover.handler(async ({ input }) => {
      const coverUrl = songsStore.songsByHash().get(input.hash)?.coverUrl;
      return { dataUrl: coverUrl ? await coverThumbnail(coverUrl) : null };
    }),
  },

  queue: {
    watch: os.queue.watch.handler(({ context, signal }) => watchQueue(context.userId, signal)),
    act: os.queue.act.handler(({ context, input }) => dispatchQueue(context.userId, input)),
    search: os.queue.search.handler(({ context, input }) => searchQueue(context.userId, input.query)),
  },

  library: {
    watch: os.library.watch.handler(({ context, signal }) => watchLibrary(context.userId, signal)),
    songs: os.library.songs.handler(({ context, input, signal }) =>
      watchLibrarySongs(context.userId, input.source, signal),
    ),
    act: os.library.act.handler(({ context, input }) => dispatchLibrary(context.userId, input)),
    page: os.library.page.handler(({ context, input }) => pageLibrary(context.userId, input)),
  },

  remote: {
    watch: os.remote.watch.handler(({ context, signal }) => watchRemote(context.userId, signal)),
    act: os.remote.act.handler(({ context, input }) => dispatchRemote(context.userId, input)),
  },

  mic: {
    watch: os.mic.watch.handler(({ context, signal }) => watchPhoneMic(context.userId, signal)),
    clock: os.mic.clock.handler(({ context, input }) => phoneMics.sync(context.userId, input)),
  },
});
