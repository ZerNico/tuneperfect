import { useNavigate } from "@tanstack/solid-router";
import { createEffect, createMemo, createSignal, For, onCleanup, onSettled, Show, untrack } from "solid-js";
import IconPhone from "~icons/ph/device-mobile-fill";

import GameLayout from "~/components/game/game-layout";
import Lyrics from "~/components/game/lyrics";
import PauseMenu from "~/components/game/pause-menu";
import PlayerLane from "~/components/game/player-lane";
import Progress from "~/components/game/progress";
import SongIntro from "~/components/game/song-intro";
import OnlineSongPlayer from "~/components/online-song-player";
import type { SongPlayerRef } from "~/components/song-player";
import SongPlayer from "~/components/song-player";
import { useNavigation } from "~/hooks/navigation";
import { cn } from "~/lib/cn";
import { bottomLyricsPlayer as pickBottomLyricsPlayer } from "~/lib/game/duet";
import { createGame } from "~/lib/game/game";
import { t } from "~/lib/i18n";
import { phoneMics } from "~/lib/phone-mic";
import { count, report } from "~/lib/report";
import { notify } from "~/lib/toast";
import { isLocalSong, isUsdbSong } from "~/lib/ultrastar/song";
import { countSong } from "~/lib/usage";
import { getColorVar } from "~/lib/utils/color";
import { libraryStore } from "~/stores/library";
import { queueStore } from "~/stores/queue-state";
import { isPartyRound, roundStore, useRoundActions } from "~/stores/round";
import { settingsStore } from "~/stores/settings";
import { songsStore } from "~/stores/songs";

export default function GameScreen() {
  const navigate = useNavigate();
  const [songPlayerRef, setSongPlayerRef] = createSignal<SongPlayerRef>();
  const [ready, setReady] = createSignal(false);
  const [canPlayThrough, setCanPlayThrough] = createSignal(false);
  const roundActions = useRoundActions();
  // Library changes found while singing wait until the song is over: rebuilding the song list
  // costs frames. Let go after the teardown: releasing can apply held changes, which mustn't be
  // written while this screen is being disposed.
  const releaseLibrary = songsStore.hold();
  onCleanup(() => queueMicrotask(releaseLibrary));

  const roundSong = () => roundStore.settings()?.songs[0];
  const isOnline = createMemo(() => {
    const song = roundSong()?.song;
    return song ? isUsdbSong(song) : false;
  });

  const localSong = createMemo(() => {
    const song = roundSong()?.song;
    return song && isLocalSong(song) ? song : null;
  });

  const usdbAudioYoutubeId = createMemo(() => {
    const song = roundSong()?.song;
    if (!song || !isUsdbSong(song)) return null;
    return song.audioYoutubeId ?? song.videoYoutubeId ?? null;
  });

  const usdbVideoYoutubeId = createMemo(() => {
    const song = roundSong()?.song;
    if (!song || !isUsdbSong(song)) return null;
    return song.videoYoutubeId ?? null;
  });

  const {
    GameProvider,
    start,
    finish,
    result,
    pause,
    resume,
    playing,
    started,
    skip,
    setPreferInstrumental,
    preferInstrumental,
  } = createGame(() => ({
    songPlayerRef: songPlayerRef(),
    song: roundSong()?.song,
  }));

  const paused = () => !playing() && started();

  useNavigation(() => ({
    layer: 0,
    actions: started()
      ? {
          back: pause,
          // Start (Tab on the keyboard) pauses too, like in most games.
          menu: pause,
          skip,
          instrumental: () => setPreferInstrumental((value) => !value),
        }
      : { back: null, menu: null, skip: null, instrumental: null },
  }));

  const waiting = createMemo(() =>
    started()
      ? []
      : (roundSong()?.players ?? []).flatMap((player) => {
          const problem = player.phone && phoneMics.problem(player.phone.userId);
          return problem ? [{ player, problem }] : [];
        }),
  );
  const [waitExpired, setWaitExpired] = createSignal(false);
  // Offline singers can join later. Connected phones get a short chance to grant permission.
  const canStart = createMemo(
    () => ready() && canPlayThrough() && (waitExpired() || waiting().every(({ problem }) => problem === "offline")),
  );
  let starting = false;
  createEffect(canStart, (can) => {
    if (!can || starting) return;
    starting = true;
    // An action: it reads the settings (mic playback) as they are when the round starts.
    const begin = async () => {
      if (!(await start())) return;
      const round = roundStore.settings();
      const song = round?.songs[0];
      if (round && song) countSong(round, song, settingsStore.general());
    };
    untrack(begin).catch((error: unknown) => {
      console.error("Failed to start the game:", error);
      report("round.start", error);
      notify({ message: t("game.microphonesFailed"), intent: "error" });
      // Not the song's fault: no result, so party modes don't drop it as unplayable.
      const id = roundStore.settings()?.queueItemId;
      if (id) queueStore.leave(id, true);
      roundActions.abortRound();
    });
  });

  onSettled(() => {
    // Keep the title readable during loading without delaying short rounds.
    const startTimeout = roundSong()?.length === "full" ? 3000 : 1600;
    const timer = setTimeout(() => setReady(true), startTimeout);
    const deadline = setTimeout(() => setWaitExpired(true), startTimeout + 5000);
    return () => {
      clearTimeout(timer);
      clearTimeout(deadline);
    };
  });

  // The round ends once, however it ends: the song finishing waits a moment for its last notes,
  // and exiting or skipping during that moment must not record it a second time.
  let roundOver = false;
  const endOnce = (end: () => void) => {
    if (roundOver) return;
    roundOver = true;
    end();
  };

  let videoFailed = false;
  const countOutcome = (outcome: "worked" | "failed") => {
    count(isOnline() ? "songs.online" : "songs.local", outcome);
    if (localSong()?.videoUrl && outcome === "worked") count("videos.play", videoFailed ? "failed" : "worked");
  };

  const endSong = (
    result: Parameters<typeof roundActions.endRound>[0],
    end: "finished" | "left",
    endMedley?: boolean,
  ) =>
    endOnce(() => {
      if (started()) {
        countOutcome("worked");
        count("round.end", end);
      }
      roundActions.endRound(result, endMedley);
    });

  const handleEnded = () => {
    // The last notes are scored once the mics' delay has passed: `finish` resolves with the final
    // result (or nothing once the screen was left).
    void finish().then((final) => {
      if (final) endSong(final, "finished");
    });
  };

  // From the pause menu: the round ends after the menu's own handling of the press.
  const handleNext = () => queueMicrotask(() => endSong(result(), "left"));
  const handleExit = () => queueMicrotask(() => endSong(result(), "left", roundSong()?.mode === "medley"));

  const gradient = () => {
    if (isPartyRound()) {
      return "gradient-party";
    }
    return "gradient-sing";
  };

  const handleRestart = () => {
    void navigate({ to: "/game/restart", replace: true });
  };

  const handleError = () =>
    endOnce(() => {
      countOutcome("failed");
      notify({ message: t("game.songFailed"), intent: "error" });
      const current = queueStore.state().current;
      if (current && current.id === roundStore.settings()?.queueItemId) {
        const failed = current.ref ?? current.medley[roundStore.results().length]?.song.ref;
        if (failed) libraryStore.markFailed(failed);
        queueStore.leave(current.id, true);
      }
      roundActions.failRound();
    });

  const players = createMemo(() => roundSong()?.players || []);
  const playerCount = createMemo(() => players().length);

  const useQuadLayout = createMemo(() => playerCount() >= 3);
  const topPlayerCount = createMemo(() => (useQuadLayout() ? 2 : 1));
  const bottomPlayerCount = createMemo(() => (useQuadLayout() ? 2 : 1));

  const topPlayers = createMemo(() => players().slice(0, topPlayerCount()));
  const bottomPlayers = createMemo(() => {
    const count = playerCount();
    if (count === 3) {
      return players().slice(topPlayerCount(), topPlayerCount() + 1);
    }
    return players().slice(topPlayerCount(), topPlayerCount() + bottomPlayerCount());
  });

  // The top lyrics bar follows the first player of the top half, the bottom one the duet's other part if sung.
  const topLyricsPlayer = () => topPlayers()[0];
  const bottomLyricsPlayer = () => pickBottomLyricsPlayer(topLyricsPlayer(), bottomPlayers(), players());

  return (
    <GameLayout>
      <GameProvider>
        <Show when={roundSong()}>
          {(roundSong) => (
            <div class="relative h-full w-full">
              <div
                class={cn("relative z-1 h-full w-full", {
                  "pointer-events-none opacity-0 fx-paused": paused(),
                })}
              >
                <div class="absolute inset-0">
                  <Show
                    when={isOnline()}
                    fallback={
                      <SongPlayer
                        smoothTime
                        volume={settingsStore.getVolume("game")}
                        onCanPlayThrough={() => setCanPlayThrough(true)}
                        ref={setSongPlayerRef}
                        playing={playing()}
                        class="h-full w-full"
                        song={localSong()}
                        onEnded={handleEnded}
                        onError={handleError}
                        onVideoFailed={() => {
                          videoFailed = true;
                        }}
                        preferInstrumental={preferInstrumental()}
                        mode="play"
                        useFades={roundSong()?.length !== "full"}
                      />
                    }
                  >
                    <OnlineSongPlayer
                      volume={settingsStore.getVolume("game")}
                      onCanPlayThrough={() => setCanPlayThrough(true)}
                      ref={setSongPlayerRef}
                      playing={playing()}
                      class="h-full w-full"
                      audioYoutubeId={usdbAudioYoutubeId()}
                      videoYoutubeId={usdbVideoYoutubeId()}
                      onEnded={handleEnded}
                      onError={handleError}
                    />
                  </Show>
                </div>

                {/* Shade the names and scores over bright footage without dimming the middle of the stage. */}
                <div class="pointer-events-none absolute inset-0 bg-[linear-gradient(90deg,black_0%,transparent_22%,transparent_74%,black_100%)] opacity-55" />

                <div class="relative z-1 flex h-full grow flex-col">
                  <Lyrics
                    voiceIndex={topLyricsPlayer()?.voice ?? 0}
                    color={topLyricsPlayer()?.microphone.color}
                    position="top"
                  />

                  <div class="flex grow flex-col" style={{ flex: topPlayerCount() }}>
                    <For each={topPlayers()}>
                      {(_, index) => (
                        <>
                          <PlayerLane index={index()} position="top" />
                          <Show when={index() < topPlayerCount() - 1}>
                            <div class="h-px bg-white/20" />
                          </Show>
                        </>
                      )}
                    </For>
                  </div>

                  <div class={cn("relative z-10", { "h-10": !useQuadLayout(), "h-7": useQuadLayout() })}>
                    <Progress />
                  </div>

                  <div class="flex grow flex-col" style={{ flex: useQuadLayout() ? 2 : 1 }}>
                    <For each={bottomPlayers()}>
                      {(_, index) => {
                        const actualIndex = () => topPlayerCount() + index();
                        return (
                          <>
                            <Show when={index() > 0}>
                              <div class="h-px bg-white/20" />
                            </Show>
                            <PlayerLane index={actualIndex()} position="bottom" />
                          </>
                        );
                      }}
                    </For>
                    <Show when={playerCount() === 3}>
                      <div class="h-px bg-white/20" />
                      <div class="flex-1" />
                    </Show>
                  </div>

                  <Lyrics
                    voiceIndex={bottomLyricsPlayer()?.voice ?? 0}
                    color={bottomLyricsPlayer()?.microphone.color}
                    position="bottom"
                  />
                </div>
              </div>

              <Show when={paused()}>
                <PauseMenu
                  song={roundSong().song}
                  class="absolute inset-0"
                  onClose={resume}
                  onExit={handleExit}
                  onNext={handleNext}
                  showNext={roundSong()?.mode === "medley" && (roundStore.settings()?.songs.length ?? 0) > 1}
                  onRestart={handleRestart}
                  gradient={gradient()}
                />
              </Show>

              <Show when={ready() && waiting().length}>
                <div class="absolute inset-x-0 bottom-[7cqh] z-3 flex flex-wrap justify-center gap-3">
                  <For each={waiting()}>
                    {({ player, problem }) => (
                      <div class="flex items-center gap-2 rounded-[0.8cqw] bg-black/75 px-5 py-3 text-xl font-bold">
                        <IconPhone style={{ color: getColorVar(player.microphone.color, 400) }} />
                        <span class="max-w-40 truncate">{player.player.username}</span>
                        <span class="text-white/80">{t(`game.phone.${problem}`)}</span>
                      </div>
                    )}
                  </For>
                </div>
              </Show>
              <SongIntro
                song={roundSong().song}
                started={started()}
                gradient={gradient()}
                accentColor={gradient() === "gradient-party" ? "purple" : "teal"}
              />
            </div>
          )}
        </Show>
      </GameProvider>
    </GameLayout>
  );
}
