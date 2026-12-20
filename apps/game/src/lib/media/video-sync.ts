/** Closer than this, in s, audio and video count as in sync. */
export const SYNC_TOLERANCE_S = 0.01;

type SyncedMedia = Pick<HTMLMediaElement, "currentTime" | "play">;

/**
 * Where the video should be for an audio position. `offset` is the song's video gap minus the output
 * latency, in s: the picture shows instantly but the sound arrives `outputLatency` late, so the video
 * trails the audio by that much.
 */
export function videoTimeFor(audioTime: number, offset: number): number {
  return audioTime + offset;
}

export function isOutOfSync(audio: SyncedMedia, video: SyncedMedia, offset: number): boolean {
  return Math.abs(videoTimeFor(audio.currentTime, offset) - video.currentTime) > SYNC_TOLERANCE_S;
}

/**
 * Starts the audio and the video in sync. When the video only begins later (it would have to be at a
 * negative time), the audio starts now and the video once it's due.
 *
 * Resolves once what starts now plays and rejects when that fails. A later video start that fails is
 * only logged: the song goes on without the picture keeping up. `signal` cancels that later start.
 */
/** The video's `play()` was refused (the audio's wasn't, or hadn't failed yet). */
export class VideoPlayError extends Error {
  constructor(cause: unknown) {
    super("Video playback was refused", { cause });
  }
}

const playVideo = (video: SyncedMedia) =>
  video.play().catch((error: unknown) => {
    throw new VideoPlayError(error);
  });

export async function playInSync(audio: SyncedMedia, video: SyncedMedia, offset: number, signal: AbortSignal) {
  const expected = videoTimeFor(audio.currentTime, offset);

  if (expected >= 0 || Math.abs(video.currentTime - expected) <= SYNC_TOLERANCE_S) {
    if (expected >= 0) video.currentTime = expected;
    await Promise.all([audio.play(), playVideo(video)]);
    return;
  }

  await audio.play();
  if (signal.aborted) return;

  const startVideo = async () => {
    signal.removeEventListener("abort", cancel);
    try {
      const start = Math.max(0, videoTimeFor(audio.currentTime, offset));
      if (!Number.isNaN(start)) video.currentTime = start;
      await video.play();
    } catch (error) {
      if (!signal.aborted) console.warn("Failed to start delayed video playback:", error);
    }
  };
  const timeout = setTimeout(() => void startVideo(), -expected * 1000);
  const cancel = () => clearTimeout(timeout);
  signal.addEventListener("abort", cancel, { once: true });
}
