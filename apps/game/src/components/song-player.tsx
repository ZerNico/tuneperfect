import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, createSignal, onSettled, type Ref, Show, untrack } from "solid-js";

import { getAudioContext } from "~/lib/audio/context";
import { cn } from "~/lib/cn";
import { platform } from "~/lib/desktop";
import { t } from "~/lib/i18n";
import { PlaybackClock, STEPPED_SOURCE } from "~/lib/media/playback-clock";
import { beatToMs } from "~/lib/ultrastar/bpm";
import { findSmartPreviewPosition } from "~/lib/ultrastar/preview";
import type { LocalSong } from "~/lib/ultrastar/song";
import { withVoices } from "~/lib/ultrastar/song-voices";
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
  mode?: "play" | "preview";
  useFades?: boolean;
  preferInstrumental?: boolean;
  /**
   * Report a smoothed time: an audio element's position stalls for a frame and then jumps, which a
   * scrolling lane shows as judder and which would place pitch frames unevenly in song time.
   */
  smoothTime?: boolean;
}

const getMediaErrorMessage = (element: HTMLMediaElement): string => {
  const mediaError = element.error;

  if (!mediaError) {
    return "Unknown media error";
  }

  let errorMessage = "";
  switch (mediaError.code) {
    case MediaError.MEDIA_ERR_ABORTED:
      errorMessage = "Media playback was aborted";
      break;
    case MediaError.MEDIA_ERR_NETWORK:
      errorMessage = "Network error occurred while loading media";
      break;
    case MediaError.MEDIA_ERR_DECODE:
      errorMessage = "Media decoding error occurred";
      break;
    case MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED:
      errorMessage = "Media format not supported";
      break;
    default:
      errorMessage = "Unknown media error";
  }

  if (mediaError.message) {
    errorMessage += ` (${mediaError.message})`;
  }

  return errorMessage;
};

const calculateReplayGainAdjustment = (gainDb: number | null, peak: number | null): number => {
  if (gainDb == null) return 1;

  const gainMultiplier = 10 ** (gainDb / 20);

  if (peak && peak > 0) {
    const maxAllowedGain = 1.0 / peak;
    return Math.min(gainMultiplier, maxAllowedGain);
  }

  return gainMultiplier;
};

export default function SongPlayer(props: SongPlayerProps) {
  const audioContext = getAudioContext();
  let audioSource: MediaElementAudioSourceNode | undefined;
  let gainNode: GainNode | undefined;

  // Persistent media elements to avoid repeated decoder/createMediaElementSource setup (leaks on macOS/WebKit)
  let audioElementRef!: HTMLAudioElement;
  let videoElementRef!: HTMLVideoElement;

  // The files to play: the instrumental if it's preferred and there is one.
  const audioUrl = createMemo(() => {
    const song = props.song;
    return (props.preferInstrumental && song?.instrumentalUrl) || song?.audioUrl || undefined;
  });
  const videoUrl = createMemo(() => props.song?.videoUrl || undefined);

  // The file each element can play through (or the video failed on). Compared with the wanted file, so a new
  // file counts as not ready at once instead of once an effect has reset a flag.
  const [audioLoaded, setAudioLoaded] = createSignal<string>();
  const [videoLoaded, setVideoLoaded] = createSignal<string>();
  const [videoFailed, setVideoFailed] = createSignal<string>();

  const videoActive = () => !!videoUrl() && videoFailed() !== videoUrl();
  // Both elements always exist; the audio drives the time, a video only when there's no audio.
  const timeSource = () => (audioUrl() ? audioElementRef : videoActive() ? videoElementRef : undefined);

  const isReady = createMemo(() => {
    if (!props.song) return false;
    const audio = audioUrl();
    const hasVideo = videoActive();
    if (!audio && !hasVideo) return false;
    if (audio && audioLoaded() !== audio) return false;
    if (hasVideo && videoLoaded() !== videoUrl()) return false;
    return true;
  });

  const targetGain = createMemo(() => {
    const song = props.song;
    return (
      (props.volume ?? 1) *
      calculateReplayGainAdjustment(song?.replayGainTrackGain ?? null, song?.replayGainTrackPeak ?? null)
    );
  });

  // Playback bookkeeping, outside Solid: only these callbacks and the media elements use it.
  /** Bumped whenever playback stops, so a start still on its way knows it's outdated. */
  let generation = 0;
  /** Started for real (`play()` went through), not just asked to. */
  let playing = false;
  /** Only the first play of a song fades in, not resuming after a pause or a switch to the instrumental. */
  let hasFadedIn = false;
  /** The song `onCanPlayThrough` was reported for. */
  let announced: LocalSong | null = null;
  /** The position while the audio switches files (it's 0 until the new one has loaded). */
  let preservedTime: number | undefined;
  let syncTimeout: ReturnType<typeof setTimeout> | undefined;
  let endCheckInterval: ReturnType<typeof setInterval> | undefined;
  let fadeOutTimeout: ReturnType<typeof setTimeout> | undefined;

  // Fallback visual: background image or cover art when video is not active
  const fallbackVisual = createMemo(() => {
    const song = props.song;
    if (!song || videoActive()) return null;
    if (song.backgroundUrl) return { type: "background" as const, url: song.backgroundUrl };
    if (song.coverUrl) return { type: "cover" as const, url: song.coverUrl };
    return null;
  });

  /** Routes the audio element through a gain node (volume, replay gain, fades). Once, with the element. */
  const connectAudio = (audio: HTMLAudioElement) => {
    audioElementRef = audio;
    try {
      audioSource = audioContext.createMediaElementSource(audio);
      gainNode = audioContext.createGain();
      audioSource.connect(gainNode);
      gainNode.connect(audioContext.destination);
    } catch (error) {
      console.warn("Failed to create audio source:", error);
      try {
        gainNode?.disconnect();
        audioSource?.disconnect();
      } catch {
        // Ignore cleanup errors
      }
      audioSource = undefined;
      gainNode = undefined;
    }
  };

  const stopPlayback = () => {
    generation++;
    playing = false;
    audioElementRef.pause();
    videoElementRef.pause();
    clearTimeout(syncTimeout);
    clearTimeout(fadeOutTimeout);
    clearInterval(endCheckInterval);
  };

  // A new song starts over: stopped, at the start, fading in again. Before the effects below, which then load it.
  createEffect(
    () => props.song,
    () => {
      stopPlayback();
      hasFadedIn = false;
      announced = null;
      for (const element of [audioElementRef, videoElementRef]) {
        if (element.getAttribute("src")) element.currentTime = 0;
      }
    },
  );

  // Volume and replay gain. A new song also drops the previous one's fades.
  createEffect(
    () => ({ song: props.song, gain: targetGain() }),
    ({ song, gain }, previous) => {
      if (!gainNode) return;
      if (previous?.song !== song) gainNode.gain.cancelScheduledValues(audioContext.currentTime);
      gainNode.gain.setValueAtTime(gain, audioContext.currentTime);
    },
  );

  // The audio file. Switching between a song's normal and instrumental audio keeps the position.
  createEffect(
    () => ({ song: props.song, url: audioUrl() }),
    ({ song, url }, previous) => {
      const audio = audioElementRef;
      // The same file for another song: it's loaded already (the song effect rewound it).
      if (previous && previous.url === url) return;

      setAudioLoaded(undefined);
      if (!url) {
        audio.removeAttribute("src");
        audio.load();
        return;
      }

      const switching = !!previous?.url && previous.song === song;
      const time = audio.currentTime;
      audio.src = url;
      if (!switching) return;

      preservedTime = time;
      const restore = () => {
        audio.currentTime = time;
        preservedTime = undefined;
      };
      audio.addEventListener("canplaythrough", restore, { once: true });
      // Another switch (or song) before this one loaded: its position no longer applies.
      return () => {
        audio.removeEventListener("canplaythrough", restore);
        preservedTime = undefined;
      };
    },
  );

  // The video file.
  createEffect(videoUrl, (url) => {
    const video = videoElementRef;
    setVideoLoaded(undefined);
    setVideoFailed(undefined);
    if (url) {
      video.src = url;
    } else {
      video.removeAttribute("src");
      video.load();
    }
  });

  // The video is only heard when there's no separate audio.
  createEffect(
    () => ({ muted: !!audioUrl(), volume: props.volume ?? 1 }),
    ({ muted, volume }) => {
      videoElementRef.muted = muted;
      videoElementRef.volume = muted ? 0 : volume;
    },
  );

  const setPreviewTime = (song: LocalSong) => {
    // Without a set start, the chorus is looked for in the notes.
    const previewStart = getPreviewStartTime(song.previewStart === null ? withVoices(song) : song, song.videoGap ?? 0);
    const videoGap = (song.videoGap ?? 0) / 1000;
    const outputLatencySec = settingsStore.general().outputLatency / 1000;

    if (audioUrl() && audioElementRef.currentTime === 0) {
      audioElementRef.currentTime = previewStart / 1000;
    }
    if (videoActive() && videoElementRef.currentTime === 0) {
      videoElementRef.currentTime = Math.max(0, previewStart / 1000 + videoGap - outputLatencySec);
    }
  };

  const applyFadeIn = () => {
    if (!props.useFades || !gainNode) return;

    const fadeInDuration = 3;
    gainNode.gain.cancelScheduledValues(audioContext.currentTime);
    gainNode.gain.setValueAtTime(0, audioContext.currentTime);
    gainNode.gain.linearRampToValueAtTime(targetGain(), audioContext.currentTime + fadeInDuration);
  };

  const applyFadeOut = () => {
    if (!props.useFades || !gainNode) return;

    const fadeOutDuration = 3;
    const currentVolume = gainNode.gain.value;

    gainNode.gain.cancelScheduledValues(audioContext.currentTime);
    gainNode.gain.setValueAtTime(currentVolume, audioContext.currentTime);
    gainNode.gain.linearRampToValueAtTime(0, audioContext.currentTime + fadeOutDuration);
  };

  const scheduleFadeOut = (song: LocalSong) => {
    clearTimeout(fadeOutTimeout);
    if (!props.useFades || !song.end) return;

    const mediaElement = timeSource();
    if (!mediaElement) return;

    const currentTime = mediaElement.currentTime * 1000;
    const fadeOutDuration = 3000;
    const timeUntilFadeOut = song.end - currentTime - fadeOutDuration;

    if (timeUntilFadeOut > 0) {
      fadeOutTimeout = setTimeout(applyFadeOut, timeUntilFadeOut);
    } else if (timeUntilFadeOut > -fadeOutDuration) {
      applyFadeOut();
    }
  };

  const syncVideoToAudio = async (song: LocalSong, audio: HTMLAudioElement, video: HTMLVideoElement) => {
    const videoGap = (song.videoGap ?? 0) / 1000;
    const outputLatencySec = settingsStore.general().outputLatency / 1000;
    // The picture shows instantly but the sound arrives `outputLatency` late: the video trails the audio by that much.
    const expectedVideoTime = audio.currentTime + videoGap - outputLatencySec;
    const gap = video.currentTime - expectedVideoTime;

    if (Math.abs(gap) <= 0.01 || expectedVideoTime >= 0) {
      if (expectedVideoTime >= 0) {
        video.currentTime = expectedVideoTime;
      }
      await Promise.all([audio.play(), video.play()]);
      return;
    }

    await audio.play();
    const delaySeconds = -expectedVideoTime;
    const started = generation;

    clearTimeout(syncTimeout);
    syncTimeout = setTimeout(async () => {
      if (started !== generation) return;
      try {
        const currentAudioTime = audio.currentTime;
        const startVideoTime = Math.max(0, currentAudioTime + videoGap - outputLatencySec);
        if (!Number.isNaN(startVideoTime)) {
          video.currentTime = startVideoTime;
        }
        await video.play();
      } catch (error) {
        if (started === generation) console.warn("Failed to start delayed video playback:", error);
      }
    }, delaySeconds * 1000);
  };

  /** Starts `song`; gives up quietly when playback was stopped meanwhile (that's `generation`). */
  const play = async (song: LocalSong, started: number) => {
    const audio = audioUrl() ? audioElementRef : undefined;
    const video = videoActive() ? videoElementRef : undefined;
    if (!audio && !video) return;

    if (audioContext.state === "suspended") {
      try {
        await audioContext.resume();
      } catch (error) {
        console.warn("Failed to resume audio context:", error);
      }
      if (started !== generation) return;
    }

    clearTimeout(syncTimeout);

    try {
      if (props.mode === "preview") {
        setPreviewTime(song);
      } else if (song.start) {
        const videoGap = (song.videoGap ?? 0) / 1000;
        const outputLatencySec = settingsStore.general().outputLatency / 1000;
        if (audio && audio.currentTime === 0) {
          audio.currentTime = song.start / 1000;
        }
        if (video && video.currentTime === 0) {
          video.currentTime = Math.max(0, song.start / 1000 + videoGap - outputLatencySec);
        }
      }

      if (!hasFadedIn) {
        hasFadedIn = true;
        applyFadeIn();
      }

      if (audio && video) {
        await syncVideoToAudio(song, audio, video);
      } else if (audio) {
        await audio.play();
      } else if (video) {
        await video.play();
      }
      if (started !== generation) return;

      playing = true;
      scheduleFadeOut(song);
    } catch (error) {
      // Stopped while starting (the play() promise rejects then): nothing went wrong.
      if (started !== generation) return;
      console.warn("Failed to start playback:", error);
      // Not half started (e.g. the video without the audio): the next change of `playing` or the song tries again.
      stopPlayback();
    }
  };

  const handleEnded = () => {
    props.onEnded?.();
  };

  const startEndTimeMonitoring = (song: LocalSong) => {
    clearInterval(endCheckInterval);
    const end = song.end;
    if (!end) return;
    endCheckInterval = setInterval(() => {
      const time = preservedTime ?? timeSource()?.currentTime ?? 0;
      if (time < end / 1000) return;
      stopPlayback();
      queueMicrotask(handleEnded);
    }, 100);
  };

  // Plays while it should and can: the song (a new one starts again) once its files are ready.
  const shouldPlay = createMemo(() => (props.playing && isReady() ? props.song : null));
  createEffect(shouldPlay, (song) => {
    if (!song) {
      stopPlayback();
      return;
    }
    const started = generation;
    startEndTimeMonitoring(song);
    // Starting is imperative, like a handler: it reads the current settings (mode, fades, latency) once.
    void untrack(() => play(song, started));
  });

  // Reported once per song, when it can first play through.
  createEffect(
    () => (isReady() ? props.song : null),
    (song) => {
      if (!song || song === announced) return;
      announced = song;
      props.onCanPlayThrough?.();
    },
  );

  const resyncOnFocus = () => {
    const song = props.song;
    const video = videoActive() ? videoElementRef : undefined;
    if (!song || !audioUrl() || !video || !playing) return;

    const audio = audioElementRef;
    const videoGap = (song.videoGap ?? 0) / 1000;
    const outputLatencySec = settingsStore.general().outputLatency / 1000;
    const expectedVideoTime = audio.currentTime + videoGap - outputLatencySec;

    if (Math.abs(expectedVideoTime - video.currentTime) > 0.01) {
      syncVideoToAudio(song, audio, video).catch((error) => console.warn("Failed to resync video on focus:", error));
    }
  };

  const handleVideoError: JSX.EventHandler<HTMLVideoElement, Event> = (event) => {
    const videoEl = event.currentTarget;
    const errorMessage = getMediaErrorMessage(videoEl);
    const failed = videoEl.getAttribute("src");
    if (!failed) return;

    setVideoFailed(failed);

    if (!audioUrl()) {
      console.error("Failed to play video:", errorMessage);
      props.onError?.();
    } else {
      console.warn("Failed to play video:", errorMessage);
    }
  };

  const handleAudioError: JSX.EventHandler<HTMLAudioElement, Event> = (event) => {
    const audioEl = event.currentTarget;
    // Errors of a removed source (no song) aren't the song's.
    if (!audioEl.getAttribute("src") || !audioUrl()) return;

    console.error("Failed to play audio:", getMediaErrorMessage(audioEl));
    props.onError?.();
  };

  const smoothClock = new PlaybackClock(undefined, STEPPED_SOURCE);
  let lastRawTime = Number.NaN;

  createRefContent(
    () => props.ref,
    () => ({
      getCurrentTime: () => {
        if (preservedTime !== undefined) return preservedTime;

        const source = timeSource();
        const raw = source?.currentTime ?? 0;
        if (!props.smoothTime) return raw;

        smoothClock.setRunning(!!source && !source.paused);
        if (raw !== lastRawTime) {
          lastRawTime = raw;
          smoothClock.sample(raw);
        }
        return smoothClock.position();
      },
      getDuration: () => {
        return timeSource()?.duration ?? 0;
      },
      setCurrentTime: (time: number) => {
        const song = props.song;
        if (!song) return;

        if (preservedTime !== undefined) {
          preservedTime = time;
        }

        smoothClock.seek(time);
        const hasVideo = videoActive();

        if (audioUrl() && hasVideo) {
          const videoGap = (song.videoGap ?? 0) / 1000;
          const outputLatencySec = settingsStore.general().outputLatency / 1000;
          audioElementRef.currentTime = time;
          videoElementRef.currentTime = time + videoGap - outputLatencySec;
        } else if (audioUrl()) {
          audioElementRef.currentTime = time;
        } else if (hasVideo) {
          videoElementRef.currentTime = time;
        }
      },
    }),
  );

  onSettled(() => {
    // macOS stops the video while the window is hidden, but not the audio.
    const handleVisibilityChange = () => {
      if (!document.hidden) resyncOnFocus();
    };
    if (platform === "macos") document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      stopPlayback();

      try {
        audioSource?.disconnect();
        gainNode?.disconnect();
      } catch {
        // Ignore disconnection errors
      }
      audioSource = undefined;
      gainNode = undefined;

      // Let go of the media now instead of whenever the elements are collected: song select keeps
      // swapping players, and each holds decoders and buffered audio/video.
      for (const element of [audioElementRef, videoElementRef]) {
        element.removeAttribute("src");
        element.load();
      }
    };
  });

  return (
    <div class={cn("relative h-full w-full bg-black", props.class)}>
      <video
        ref={videoElementRef}
        aria-label={t("common.songVideo")}
        class={cn("h-full w-full object-cover", { hidden: !videoActive() })}
        preload="auto"
        crossorigin="anonymous"
        onCanPlayThrough={(event) => setVideoLoaded(event.currentTarget.getAttribute("src") ?? undefined)}
        onEnded={() => {
          if (!audioUrl()) handleEnded();
        }}
        onError={handleVideoError}
      />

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

      <audio
        ref={connectAudio}
        aria-label={t("common.songAudio")}
        preload="auto"
        crossorigin="anonymous"
        onCanPlayThrough={(event) => setAudioLoaded(event.currentTarget.getAttribute("src") ?? undefined)}
        onEnded={handleEnded}
        onError={handleAudioError}
      />
    </div>
  );
}

const getPreviewStartTime = (song: LocalSong, videoGap: number): number => {
  const videoGapSeconds = videoGap / 1000;

  if (song.previewStart !== null) {
    return Math.max(0, song.previewStart);
  }

  const smartPreviewTime = findSmartPreviewPosition(song);

  if (smartPreviewTime !== null) {
    const previewGap = videoGapSeconds < 0 ? videoGapSeconds : 0;
    return Math.max(0, (smartPreviewTime + previewGap) * 1000);
  }

  const firstNote = song.voices[0]?.phrases[0]?.notes[0];
  if (!firstNote) {
    return 0;
  }

  const previewGap = videoGapSeconds < 0 ? videoGapSeconds : 0;
  return Math.max(0, (beatToMs(song, firstNote.startBeat) / 1000 - 2 + previewGap) * 1000);
};
