import { createSignal, Errored, For, Loading, onCleanup, onSettled, Show } from "solid-js";

import Confetti from "~/components/fx/confetti";
import Fireworks from "~/components/fx/fireworks";
import HighscoreList from "~/components/highscore-list";
import KeyHints from "~/components/key-hints";
import Layout from "~/components/layout";
import UpNext from "~/components/queue/up-next";
import ScoreLane, { type LaneSize } from "~/components/score/score-lane";
import TitleBar from "~/components/title-bar";
import Button from "~/components/ui/button";
import { useNavigation } from "~/hooks/navigation";
import { useQueueActions } from "~/hooks/queue-actions";
import { cn } from "~/lib/cn";
import { effectsEnabled, effectsEnabledNow } from "~/lib/fx";
import { useRoundResults } from "~/lib/game/round-results";
import { t } from "~/lib/i18n";
import { useRemoteQueueStart } from "~/lib/queue/remote-start";
import { coverTransition } from "~/lib/round-transition";
import { playSound, type SoundName } from "~/lib/sound";
import type { TierId } from "~/lib/utils/score";
import { isPartyRound, useRoundActions } from "~/stores/round";

// Reveal timeline
const ENTRANCE_MS = 420;
/** A tick every time the bars cover this share of the way, so ticks slow down as the bars do. */
const TICK_STEP = 0.025;
const TIER_DELAY_MS = 350;
const STATS_DELAY_MS = 900;
const DONE_DELAY_MS = 600;

const RANK_SOUNDS: Record<TierId, SoundName> = {
  e: "tierE",
  d: "tierD",
  c: "tierC",
  b: "tierB",
  a: "tierA",
  aplus: "tierAPlus",
  s: "tierS",
  splus: "tierSPlus",
};

/** How long a sound builds up before the hit that belongs to the rank landing: the drum roll starts during the race. */
const RANK_SOUND_LEAD_MS: Partial<Record<TierId, number>> = { a: 1350 };

const CONFETTI_COLORS = [
  "var(--color-yellow-300)",
  "var(--color-pink-400)",
  "var(--color-sky-400)",
  "var(--color-green-400)",
  "var(--color-purple-400)",
];

export default function ScoreScreen() {
  const round = useRoundResults();
  const roundActions = useRoundActions();
  const queue = useQueueActions();

  const laneSize = (): LaneSize => {
    const count = round.players().length;
    return count === 1 ? "lg" : count === 2 ? "md" : "sm";
  };

  // Reveal state
  const [fill, setFill] = createSignal(0);
  const [tiersShown, setTiersShown] = createSignal(0);
  const [statsShown, setStatsShown] = createSignal(false);
  const [done, setDone] = createSignal(false);
  // Without effects the reveal is instant from the start; read once, the reveal doesn't restart.
  const [instant, setInstant] = createSignal(!effectsEnabledNow());
  const [confetti, setConfetti] = createSignal<number>();
  const [flash, setFlash] = createSignal<number>();
  const [fireworks, setFireworks] = createSignal<number>();

  let frame: number | undefined;
  const timers: ReturnType<typeof setTimeout>[] = [];
  const at = (ms: number, callback: () => void) => timers.push(setTimeout(callback, ms));
  /** Cut off the sounds still building up to their rank: when the reveal is skipped, their hit would come too late. */
  const buildUps: (() => void)[] = [];
  const stop = () => {
    if (frame !== undefined) cancelAnimationFrame(frame);
    timers.forEach(clearTimeout);
    timers.length = 0;
    buildUps.forEach((cutOff) => cutOff());
    buildUps.length = 0;
  };
  onCleanup(stop);

  const ranks = () => new Set(round.players().map((result) => result.tier));

  /** Each distinct rank sound plays once, timed for all ranks landing together in `landing` ms. */
  const scheduleRankSounds = (landing: number) => {
    const tiers = ranks();
    // Uncorrelated sounds add up in power, so 1/√n keeps the mix about as loud as one sound.
    const gain = 1 / Math.sqrt(tiers.size);
    for (const tier of tiers) {
      const lead = RANK_SOUND_LEAD_MS[tier] ?? 0;
      at(Math.max(0, landing - lead), () => {
        const cutOff = playSound(RANK_SOUNDS[tier], { gain });
        if (lead) buildUps.push(cutOff);
      });
    }
  };

  const showRanks = () => {
    const tiers = ranks();
    setTiersShown(round.players().length);
    buildUps.length = 0;

    if (tiers.has("s")) setConfetti(Date.now());
    if (tiers.has("splus")) {
      setFlash(Date.now());
      setFireworks(Date.now());
    }
  };

  const finish = () => {
    stop();
    setFill(1);
    setTiersShown(round.players().length);
    setStatsShown(true);
    setDone(true);
  };

  const start = () => {
    stop();
    setFill(0);
    setTiersShown(0);
    setStatsShown(false);
    setDone(false);

    const race = round.race();
    if (!effectsEnabledNow() || !race.duration) {
      finish();
      return;
    }

    scheduleRankSounds(ENTRANCE_MS + race.duration + TIER_DELAY_MS);
    // Let the players reach their lanes before the first points land.
    const startTime = performance.now() + ENTRANCE_MS;
    let lastTick = 0;
    const step = (now: number) => {
      const progress = Math.min(Math.max(0, now - startTime) / race.duration, 1);
      const eased = race.progress(progress);
      setFill(eased);

      if (eased - lastTick >= TICK_STEP) {
        lastTick = eased;
        playSound("countTick");
      }

      if (progress < 1) {
        frame = requestAnimationFrame(step);
        return;
      }

      at(TIER_DELAY_MS, showRanks);
      at(TIER_DELAY_MS + STATS_DELAY_MS, () => setStatsShown(true));
      at(TIER_DELAY_MS + STATS_DELAY_MS + DONE_DELAY_MS, () => setDone(true));
    };
    frame = requestAnimationFrame(step);
  };

  onSettled(() => {
    if (!round.players().length) {
      finish();
      return;
    }
    // Local scores are saved right away; the online upload runs on its own and is never waited for.
    round.commit();
    start();
  });

  const handleContinue = () => {
    if (!done()) {
      // First press skips the reveal.
      setInstant(true);
      finish();
      return;
    }

    playSound("confirm");
    roundActions.returnRound();
  };

  // Every sung round ends the same way, whether it came from the queue or straight from the song
  // list: Back returns to the songs, and the footer offers the next queued song if there is one.
  const sung = () => !isPartyRound();
  useNavigation(() => ({ actions: { back: sung() && !done() ? queue.finish : null } }));
  // Like the footer's Next song: once the scores are in, after a sung round.
  useRemoteQueueStart({
    enabled: () => sung() && done(),
    loading: queue.loading,
    next: queue.next,
    medley: queue.playMedley,
  });

  const isWinner = (total: number) => round.players().length > 1 && total === round.topScore();

  return (
    <Layout
      intent="secondary"
      header={
        <div class="flex items-center justify-between gap-8">
          <TitleBar title={t("score.title")} onBack={sung() ? queue.finish : undefined} />
          <Show when={round.singleSong()}>
            {(song) => (
              <div class="flex min-w-0 items-center gap-3">
                <div class="min-w-0 text-right font-bold">
                  <div class="max-w-[42cqw] truncate text-xl">{song().title}</div>
                  <div class="max-w-[42cqw] truncate text-sm text-white/65">{song().artist}</div>
                </div>
                <Show when={song().coverUrl}>
                  {(cover) => (
                    <img
                      class="song-art size-12 rounded-[0.5cqw] object-cover"
                      style={{ "--art": coverTransition(cover()) }}
                      src={cover()}
                      alt=""
                    />
                  )}
                </Show>
              </div>
            )}
          </Show>
        </div>
      }
      footer={
        <Show
          when={sung() && done()}
          fallback={
            <div class="flex h-12 items-center justify-between gap-8">
              <div class="flex items-center gap-4">
                <KeyHints hints={sung() ? ["back", "confirm"] : ["confirm"]} />
              </div>
              <Button
                selected
                size="sm"
                gradient={isPartyRound() ? "gradient-party" : "gradient-sing"}
                class="w-[16cqw]"
                onClick={handleContinue}
              >
                {done() ? t("score.continue") : t("score.skip")}
              </Button>
            </div>
          }
        >
          <UpNext actions={queue} />
        </Show>
      }
    >
      <Show when={effectsEnabled() && flash()} keyed>
        {(_) => <div class="pointer-events-none absolute inset-0 z-20 animate-flash bg-white" />}
      </Show>
      <Fireworks trigger={fireworks()} class="z-20" />
      <Confetti trigger={confetti()} colors={CONFETTI_COLORS} count={60} class="z-20" />

      <div class="flex h-full min-h-0 gap-10">
        <div
          class={cn("flex min-h-0 min-w-0 grow flex-col justify-center", {
            "gap-6": laneSize() !== "sm",
            "gap-2.5": laneSize() === "sm",
          })}
        >
          <For
            each={round.players()}
            fallback={<p class="text-center text-2xl font-bold text-white/75">{t("score.unavailable")}</p>}
          >
            {(result, index) => (
              <ScoreLane
                result={result}
                shownScore={round.race().scoreAt(index(), fill())}
                maxScore={round.maxScore()}
                size={laneSize()}
                index={index()}
                slot={round.race().slots[index()]!}
                tierRevealed={tiersShown() > index()}
                statsRevealed={statsShown()}
                newRecord={statsShown() && round.isNewRecord(result)}
                winner={done() && isWinner(result.total)}
                instant={instant()}
              />
            )}
          </For>
        </div>

        <Show when={round.tracksHighscore()}>
          <div
            class={cn("flex w-[21cqw] shrink-0 flex-col justify-center transition-opacity duration-500", {
              "opacity-0": !done(),
            })}
          >
            {/* Its own boundary: the lanes never wait for the leaderboard or go down with it. The online
                scores join the local ones once they're in (useRoundResults doesn't wait for them either). */}
            <Errored
              fallback={
                <p class="flex h-[40cqh] items-center justify-center text-center text-lg text-white/50">
                  {t("score.highscoresFailed")}
                </p>
              }
            >
              <Loading fallback={<div class="h-[40cqh]" />}>
                <HighscoreList scores={round.highscores()} class="h-[40cqh] w-full" />
              </Loading>
            </Errored>
          </div>
        </Show>
      </div>
    </Layout>
  );
}
