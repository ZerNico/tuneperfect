import { useQuery } from "@tanstack/solid-query";
import { createEffect, createMemo, createSignal } from "solid-js";

import HighscoreList, { type Highscore } from "~/components/highscore-list";
import { cn } from "~/lib/cn";
import { highscoreQueryOptions, queryDataOr } from "~/lib/queries";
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

  // Starts over with every song, in the same update: no frame pairs the new song with the old one's answer.
  const [rested, setRested] = createSignal(() => {
    void props.songHash;
    return false;
  });
  createEffect(
    () => props.songHash,
    () => {
      const timer = setTimeout(() => setRested(true), SETTLE_MS);
      return () => clearTimeout(timer);
    },
  );
  /** The song to ask the server about. Stays `null` while scrolling, so the query isn't set up again for each song. */
  const asked = createMemo(() => (rested() && lobbyStore.lobby() ? props.songHash : null));

  const online = useQuery(() => ({
    ...highscoreQueryOptions(asked() ?? "", difficulty()),
    enabled: asked() !== null,
  }));

  const onlineScores = (): Highscore[] => (asked() === null ? [] : (queryDataOr(online, null) ?? []));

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
