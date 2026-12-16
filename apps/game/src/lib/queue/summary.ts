import { t } from "~/lib/i18n";
import { libraryStore } from "~/stores/library";

import { type QueueItem, queueSongId } from "./session";

/** A round has one public identity. Excerpts never masquerade as queued full songs. */
export function roundSummary(item: QueueItem) {
  if (item.medley) {
    const titles = item.medley.slice(0, 3).map(({ song }) => libraryStore.resolve(song.ref)?.title ?? song.ref.title);
    return {
      songId: `medley:${item.id}`,
      title: t("queue.medley", { count: item.medley.length }),
      artist: titles.join(" · ") + (item.medley.length > titles.length ? " …" : ""),
    };
  }
  const ref = libraryStore.resolve(item.ref)?.ref ?? item.ref;
  return { songId: queueSongId(ref), title: ref.title, artist: ref.artist };
}
