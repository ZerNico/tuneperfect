import { createEffect, createMemo, createSignal, onSettled, type Ref, Show, untrack } from "solid-js";

import { getAudioContext } from "~/lib/audio/context";
import { cn } from "~/lib/cn";
import { platform } from "~/lib/desktop";
import { t } from "~/lib/i18n";
import { AudioGraph } from "~/lib/media/audio-graph";
import { PlaybackController, type PlaybackSource } from "~/lib/media/playback-controller";
import type { LocalSong } from "~/lib/ultrastar/song";
import { createRefContent } from "~/lib/utils/ref";
import { settingsStore } from "~/stores/settings";

export interface SongPlayerRef {
  getCurrentTime: () => number;
  getDuration: () => number;
  setCurrentTime: (time: number) => void;
}

interface SongPlayerProps {
  ref?: Ref<SongPlayerRef>;
  song: LocalSong | null;
  volume?: number;
  playing?: boolean;
  class?: string;
  onCanPlayThrough?: () => void;
  onEnded?: () => void;
  onError?: () => void;
  /** The song goes on without its video. */
  onVideoFailed?: () => void;
  mode?: "play" | "preview";
  useFades?: boolean;
  preferInstrumental?: boolean;
  /**
   * Report a smoothed time: an audio element's position stalls for a frame and then jumps, which a
   * scrolling lane shows as judder and which would place pitch frames unevenly in song time.
   */
  smoothTime?: boolean;
}

const sameSource = (a: PlaybackSource, b: PlaybackSource) =>
  a.song === b.song && a.audioUrl === b.audioUrl && a.videoUrl === b.videoUrl;

/**
 * Plays a local song's audio and video. The playback itself is `PlaybackController`; this derives what
 * it should play and hands that over.
 */
export default function SongPlayer(props: SongPlayerProps) {
  // The files to play: the instrumental if it's preferred and there is one.
  const audioUrl = createMemo(() => {
    const song = props.song;
    return (props.preferInstrumental && song?.instrumentalUrl) || song?.audioUrl || undefined;
  });
  const videoUrl = createMemo(() => props.song?.videoUrl || undefined);
  const source = createMemo((): PlaybackSource => ({ song: props.song, audioUrl: audioUrl(), videoUrl: videoUrl() }), {
    equals: sameSource,
  });

  // The video this player gave up on (the song plays on with its audio or picture).
  const [videoFailed, setVideoFailed] = createSignal<string>();
  // Compared with the wanted file, so a new one counts as active at once.
  const videoActive = () => !!videoUrl() && videoFailed() !== videoUrl();

  // Persistent media elements to avoid repeated decoder/createMediaElementSource setup (leaks on macOS/WebKit)
  const video = (
    <video
      aria-label={t("common.songVideo")}
      class={cn("h-full w-full object-cover", { hidden: !videoActive() })}
      preload="auto"
      crossorigin="anonymous"
    />
  ) as HTMLVideoElement;
  const audio = (
    <audio aria-label={t("common.songAudio")} preload="auto" crossorigin="anonymous" />
  ) as HTMLAudioElement;

  const controller = new PlaybackController(
    audio,
    video,
    new AudioGraph(getAudioContext(), audio),
    // Read when playback starts or seeks, like in a handler: changing them doesn't restart anything.
    () =>
      untrack(() => ({
        mode: props.mode ?? "play",
        useFades: !!props.useFades,
        outputLatencyMs: settingsStore.general().outputLatency,
      })),
    // Callbacks are actions: they may run from the effects below, so props are read untracked.
    {
      onReady: () => untrack(() => props.onCanPlayThrough?.()),
      onEnded: () => untrack(() => props.onEnded?.()),
      onError: () => untrack(() => props.onError?.()),
      onVideoFailed: (url) => {
        setVideoFailed(url);
        untrack(() => props.onVideoFailed?.());
      },
    },
  );

  // Before the source, so a new song starts at the right level.
  createEffect(
    () => props.volume ?? 1,
    (volume) => {
      controller.setVolume(volume);
    },
  );

  createEffect(source, (next, previous) => {
    if (next.videoUrl !== previous?.videoUrl) setVideoFailed(undefined);
    const pending = new AbortController();
    controller.setSource(next, pending.signal);
    return () => pending.abort();
  });

  // Plays once the files are ready; a new song (or a failed start) waits for that again.
  const shouldPlay = createMemo(() => !!props.playing);
  createEffect(shouldPlay, (playing) => {
    controller.setPlaying(playing);
  });

  createRefContent(
    () => props.ref,
    () => {
      const smooth = !!props.smoothTime;
      return {
        getCurrentTime: () => controller.currentTime(smooth),
        getDuration: () => controller.duration(),
        setCurrentTime: (time: number) => controller.seek(time),
      };
    },
  );

  onSettled(() => {
    // macOS stops the video while the window is hidden, but not the audio.
    const handleVisibilityChange = () => {
      if (!document.hidden) controller.resync();
    };
    if (platform === "macos") document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      // Song select keeps swapping players, and each holds decoders and buffered audio/video.
      controller.dispose();
    };
  });

  // Fallback visual: background image or cover art when video is not active
  const fallbackVisual = createMemo(() => {
    const song = props.song;
    if (!song || videoActive()) return null;
    if (song.backgroundUrl) return { type: "background" as const, url: song.backgroundUrl };
    if (song.coverUrl) return { type: "cover" as const, url: song.coverUrl };
    return null;
  });

  return (
    <div class={cn("relative h-full w-full bg-black", props.class)}>
      {video}

      <Show when={fallbackVisual()}>
        {(visual) => (
          <Show
            when={visual().type === "cover" && visual()}
            fallback={<img alt="" class="h-full w-full object-contain" src={visual().url} />}
          >
            {(cover) => (
              <div class="relative h-full w-full">
                <img src={cover().url} alt="" class="absolute inset-0 h-full w-full object-cover blur-2xl" />
                <img src={cover().url} alt="" class="relative h-full w-full object-contain" />
              </div>
            )}
          </Show>
        )}
      </Show>

      {audio}
    </div>
  );
}
