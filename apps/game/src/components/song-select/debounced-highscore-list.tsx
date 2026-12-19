import { useQuery } from "@tanstack/solid-query";
import { createEffect, createMemo, createSignal } from "solid-js";

import HighscoreList, { type Highscore } from "~/components/highscore-list";
import { cn } from "~/lib/cn";
import { highscoreQueryOptions } from "~/lib/queries";
import { lobbyStore } from "~/stores/lobby";
import { localStore } from "~/stores/local";
import { settingsStore } from "~/stores/settings";

/** How long a song has to stay selected before its online highscores are asked for. */
const SETTLE_MS = 1000;

interface DebouncedHighscoreListProps {
  songHash: string;
  stacked: boolean;
}

/**
 * Highscores of the selected song: local ones right away, online ones once the selection rested
 * (scrolling past songs doesn't ask the server for each). Shares its query with the score screen.
 */
export function DebouncedHighscoreList(props: DebouncedHighscoreListProps) {
  const difficulty = () => settingsStore.general().difficulty;

  // The hash once it rested: the query only ever asks for a song that stayed selected.
  const [settledHash, setSettledHash] = createSignal<string | null>(null);
  createEffect(
    () => props.songHash,
    (hash) => {
      const timer = setTimeout(() => setSettledHash(hash), SETTLE_MS);
      return () => clearTimeout(timer);
    },
  );
  const settled = createMemo(() => settledHash() === props.songHash);

  const online = useQuery(() => ({
    ...highscoreQueryOptions(settledHash() ?? "", difficulty()),
    enabled: settled() && !!lobbyStore.lobby(),
  }));

  // Never another song's scores under this one: online ones only for the settled song, and only once they're
  // there (a pending or disabled query would suspend the read).
  const onlineScores = (): Highscore[] => {
    if (!settled() || !lobbyStore.lobby() || online.isPending || online.isLoadingError) return [];
    return online.data ?? [];
  };

  const highscores = createMemo((): Highscore[] => [
    ...onlineScores(),
    ...localStore.getScoresForSong(props.songHash, difficulty()),
  ]);

  return (
    <div
      class={cn(
        "min-h-0 min-w-0 transition-opacity duration-250",
        // Use the space alongside the center toolbar, above the unselected covers.
        props.stacked ? "-mb-12 w-full flex-1" : "h-full w-[21cqw]",
        { "opacity-0": highscores().length === 0 },
      )}
    >
      <HighscoreList scores={highscores()} class="w-full" />
    </div>
  );
}
