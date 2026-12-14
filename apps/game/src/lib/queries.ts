import { safe } from "@orpc/client";
import { queryOptions } from "@tanstack/solid-query";

import { lobbyStore } from "~/stores/lobby";

import { client } from "./orpc";

// The query functions answer without a lobby (offline), so they must run without connectivity too: the default
// network mode would pause them, and a paused query's data never arrives.

export const lobbyQueryOptions = () =>
  queryOptions({
    queryKey: ["lobby", lobbyStore.lobby()?.lobby.id ?? null],
    refetchInterval: 5000,
    refetchOnMount: true,
    refetchOnWindowFocus: true,
    networkMode: "always",
    queryFn: async () => {
      // Without a lobby there's no club either (`clearLobby` resets it).
      if (!lobbyStore.lobbyNow()) return null;

      const [error, data] = await safe(client.lobby.currentLobby.call());

      // Throw instead of returning null: a failed refetch keeps the last known lobby, so a short
      // API hiccup doesn't empty the player list (and block party games with "not enough players").
      if (error) throw error;

      // Highscores are per club: their queries follow the club the lobby has selected. (After the await: Query may
      // call this from inside a computation, where signal writes aren't allowed.)
      lobbyStore.setSelectedClubId(data.selectedClub?.id ?? null);
      return data;
    },
  });

/** All highscore queries; invalidate after the scores or the lobby's club changed. */
export const highscoreQueryKeyRoot = ["highscore"] as const;

export const highscoreQueryOptions = (
  hash: string,
  difficulty?: "easy" | "medium" | "hard",
  options?: { enabled: boolean },
) =>
  queryOptions({
    // The API ranks the lobby's players within its selected club, so both belong in the key.
    queryKey: [
      ...highscoreQueryKeyRoot,
      lobbyStore.lobby()?.lobby.id ?? null,
      lobbyStore.selectedClubId(),
      hash,
      difficulty,
    ],
    networkMode: "always",
    queryFn: async () => {
      if (!lobbyStore.lobbyNow()) return null;

      const [error, data] = await safe(client.highscore.getHighscores.call({ hash, difficulty }));

      // Like the lobby: a failed refetch keeps the scores shown instead of emptying the list.
      if (error) throw error;

      return data;
    },
    ...options,
  });

export const availableClubsQueryOptions = () =>
  queryOptions({
    queryKey: ["availableClubs", lobbyStore.lobby()?.lobby.id ?? null],
    refetchInterval: 10000,
    networkMode: "always",
    queryFn: async () => {
      if (!lobbyStore.lobbyNow()) return [];

      const [error, data] = await safe(client.lobby.getAvailableClubs.call());

      // A failed refetch keeps the last known clubs; a failed first load shows as an error.
      if (error) throw error;

      return data;
    },
  });

/**
 * The query's data, or `fallback` while its first load is pending (or disabled) or failed. Never suspends, for
 * secondary data that mustn't hold the screen; a failed refresh keeps the data it had.
 */
export function queryDataOr<T, F>(query: { isPending: boolean; isLoadingError: boolean; data: T }, fallback: F): T | F {
  return query.isPending || query.isLoadingError ? fallback : query.data;
}
