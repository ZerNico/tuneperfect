import { debounce } from "@solid-primitives/scheduled";
import { createEffect, createSignal, onSettled } from "solid-js";

import { subscribePitchStream } from "~/lib/audio/pitch-stream";
import { type RecordingLease, recorder } from "~/lib/audio/recorder";
import { t } from "~/lib/i18n";

interface MicLevelMeterProps {
  /** Stable device ID. Preferred over `name` for selecting the device. */
  deviceId: () => string | undefined;
  name: () => string | null;
  channel: () => number;
  gain: () => number;
  threshold: () => number;
}

export default function MicLevelMeter(props: MicLevelMeterProps) {
  const [level, setLevel] = createSignal(0);
  const [active, setActive] = createSignal(false);

  // The recorder is shared with the game: it serializes starts and stops, and only the newest
  // owner's release stops it, so a quick device change or leaving the screen can't stop the wrong one.
  let lease: RecordingLease | undefined;
  // Set on unmount: an in-flight start must not leave the microphone recording.
  let disposed = false;

  const startPreview = async () => {
    if (disposed) return;
    const name = props.name();
    if (!name) return;

    // Prefer the stable device id; the backend falls back to name matching
    // when no id is set (and name is always sent for that fallback).
    const current = recorder.acquire({
      microphones: [
        { deviceId: props.deviceId(), name, channel: props.channel(), gain: props.gain(), threshold: 0, delay: 0 },
      ],
      playbackEnabled: false,
      playbackVolume: 0,
    });
    lease = current;
    // Not active until this start is through: a failed replacement mustn't look like it's running.
    setActive(false);
    const started = await current.ready.catch(() => false);
    if (lease !== current || disposed) return;
    setActive(started);
  };

  // oxlint-disable-next-line solid/reactivity
  const debouncedRestart = debounce(startPreview, 300);

  // Restart the recording stream when the device or channel changes, and for the gain too: it's
  // baked into the audio processor.
  createEffect(
    () => [props.deviceId(), props.name(), props.channel(), props.gain()],
    () => {
      debouncedRestart();
    },
  );

  // dB scale so quiet sounds are still visible and loud ones don't just max out
  const ampToMeter = (amp: number): number => {
    if (amp <= 0) return 0;
    const db = 20 * Math.log10(amp);
    const minDb = -60;
    return Math.max(0, Math.min(1, (db - minDb) / -minDb));
  };

  // Smooth out the meter: jumps up instantly but falls off gradually, by 15% every 50 ms.
  let peakHold = 0;
  let lastBatchAt = 0;
  const DECAY_PER_50_MS = 0.85;

  // Levels come with the pitch stream, a batch about every 18 ms while recording.
  createEffect(active, (isActive) => {
    if (!isActive) {
      setLevel(0);
      return;
    }

    return subscribePitchStream((batch, receivedAt) => {
      let peak = -1;
      for (const frame of batch.frames) if (frame.mic === 0) peak = Math.max(peak, frame.level);
      if (peak < 0) return;

      const meter = ampToMeter(peak);
      const decay = DECAY_PER_50_MS ** ((receivedAt - (lastBatchAt || receivedAt)) / 50);
      lastBatchAt = receivedAt;
      peakHold = meter >= peakHold ? meter : peakHold * decay;
      setLevel(peakHold);
    });
  });

  onSettled(() => () => {
    disposed = true;
    debouncedRestart.clear();
    void lease?.release();
  });

  const percentage = () => level() * 100;

  // Matches the peak check in Rust's above_noise_threshold exactly
  const thresholdPercentage = () => ampToMeter(props.threshold() / 100) * 100;

  return (
    <div class="grid h-16 items-center overflow-hidden rounded-[0.8cqw]">
      <div class="z-2 col-start-1 row-start-1 grid w-full grid-cols-[2fr_3fr] items-center gap-8 px-10">
        <div class="truncate text-xl font-bold">{t("settings.sections.microphones.level")}</div>
        <div class="flex items-center gap-8">
          <div class="relative grid h-3 grow items-center overflow-hidden rounded-full">
            <div class="col-start-1 row-start-1 h-full w-full rounded-full bg-black/20" />
            <div
              class="col-start-1 row-start-1 h-full w-full transition-[clip-path] duration-75"
              style={{
                background:
                  "linear-gradient(to right, #155e75 0%, #10b981 50%, #10b981 75%, #fbbf24 90%, #ef4444 100%)",
                "clip-path": `inset(0 ${100 - percentage()}% 0 0)`,
              }}
            />
            <div
              class="z-1 col-start-1 row-start-1 h-full w-0.5 bg-white/50"
              style={{ "margin-left": `${thresholdPercentage()}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
