import { Dynamic } from "@solidjs/web";
import { createMemo, Show, untrack } from "solid-js";
import IconPhone from "~icons/ph/device-mobile-fill";
import IconMicrophoneSlash from "~icons/ph/microphone-slash-fill";

import { cn } from "~/lib/cn";
import { useGame } from "~/lib/game/game-context";
import { createPlayer } from "~/lib/game/player";
import { t } from "~/lib/i18n";
import { phoneMics } from "~/lib/phone-mic";
import { beatToMs } from "~/lib/ultrastar/bpm";
import { roundStore } from "~/stores/round";
import { settingsStore } from "~/stores/settings";

import Avatar from "../ui/avatar";
import ComboCounter from "./combo-counter";
import PhraseRating from "./phrase-rating";
import Pitch from "./pitch";
import Score from "./score";
import ScrollingLane from "./scrolling-lane";

interface PlayerLaneProps {
  index: number;
  position: "top" | "bottom";
}

export default function PlayerLane(props: PlayerLaneProps) {
  const playerState = createPlayer(() => ({
    index: props.index,
  }));
  const { PlayerProvider, player, phrase } = playerState;
  const game = useGame();
  const isCompact = () => game.playerCount() > 2;
  // Chosen once per round; switching mid-song would rebuild the lane.
  // Read once: a lane never switches views mid-round.
  const view = untrack(() => settingsStore.general().singingView);
  /** Why this player can't be heard right now. */
  const micProblem = () => {
    if (!game.playing()) return undefined;
    if (game.micMissing(props.index)) return { icon: IconMicrophoneSlash, text: t("game.microphone.missing") };
    const phone = roundStore.settings()?.songs[0]?.players[props.index]?.phone;
    const problem = phone && phoneMics.problem(phone.userId);
    return problem ? { icon: IconPhone, text: t(`game.phone.${problem}`) } : undefined;
  };

  // Hide the lane during long breaks: more than 20s to the next phrase hides it, 10s before it
  // shows again. Recomputed every frame, but only notifies when the flag flips.
  const shouldHide = createMemo((hidden: boolean = false) => {
    const p = phrase();
    const song = game.song();
    if (!p || !song || !game.started()) {
      return false;
    }

    const phraseStartBeat = p.notes[0]?.startBeat;
    if (phraseStartBeat === undefined) {
      return false;
    }

    const timeUntilPhraseMs = beatToMs(song, phraseStartBeat) - game.ms();

    if (timeUntilPhraseMs > 20000) {
      return true;
    }
    if (timeUntilPhraseMs <= 10000) {
      return false;
    }
    return hidden;
  });

  return (
    <PlayerProvider>
      <div class="relative flex-1">
        <div
          class={cn("relative flex h-full w-full", {
            "opacity-0 fx-paused": shouldHide(),
            "transition-opacity duration-2000": !shouldHide(),
          })}
        >
          {view === "scrolling" ? <ScrollingLane /> : <Pitch />}
        </div>
        <div class="pointer-events-none absolute top-1/2 right-[3cqw] -translate-y-1/2">
          <PhraseRating />
        </div>
        <div
          class={cn("absolute right-0 left-0 flex items-center justify-between px-[3cqw]", {
            "top-[1.5cqh]": props.position === "bottom",
            "bottom-[1.5cqh]": props.position === "top",
          })}
        >
          <Show when={player()}>
            {(player) => (
              <div class={cn("flex items-center", { "gap-[0.7cqw]": !isCompact(), "gap-[0.5cqw]": isCompact() })}>
                <div class="singer flex items-center gap-[inherit]" style={{ "--singer": `singer-${props.index}` }}>
                  <div class={cn("shrink-0", { "size-[2.6cqw]": !isCompact(), "size-[1.9cqw]": isCompact() })}>
                    <Avatar user={player()} class="size-full" />
                  </div>
                  {/* White tag, like the title chips; `text-box` centres the letters in it. */}
                  <span
                    class={cn(
                      "rounded-[0.4cqw] bg-white font-black text-slate-900 [text-box:trim-both_cap_alphabetic]",
                      {
                        "px-[0.6cqw] py-[0.45cqw] text-lg": !isCompact(),
                        "px-[0.45cqw] py-[0.35cqw] text-sm": isCompact(),
                      },
                    )}
                  >
                    {player().username}
                  </span>
                </div>
                <Show when={micProblem()}>
                  {(problem) => (
                    <span
                      class={cn(
                        "flex items-center gap-[0.3cqw] rounded-[0.4cqw] bg-black/40 font-bold text-white/90 [text-box:trim-both_cap_alphabetic]",
                        {
                          "px-[0.6cqw] py-[0.45cqw] text-lg": !isCompact(),
                          "px-[0.45cqw] py-[0.35cqw] text-sm": isCompact(),
                        },
                      )}
                    >
                      <Dynamic component={problem().icon} />
                      {problem().text}
                    </span>
                  )}
                </Show>
              </div>
            )}
          </Show>
          <div
            class={cn("flex items-center", {
              "gap-4": !isCompact(),
              "gap-3": isCompact(),
            })}
          >
            <ComboCounter />
            <Score />
          </div>
        </div>
      </div>
    </PlayerProvider>
  );
}
