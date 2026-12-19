import type { LibraryEntry } from "~/lib/library/types";
import { libraryStore } from "~/stores/library";

/**
 * A USDB song's cover for phones, which load it themselves (local covers go through `songs.cover`). Nothing while
 * offline, when the TV doesn't show USDB covers either.
 */
export function phoneCover(entry: LibraryEntry | undefined): { coverUrl?: string } {
  if (entry?.ref.source !== "usdb") return {};
  const url = libraryStore.coverUrl(entry);
  return url && /^https?:\/\//.test(url) ? { coverUrl: url } : {};
}
