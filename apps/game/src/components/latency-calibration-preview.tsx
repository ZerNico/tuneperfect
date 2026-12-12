import { createSignal, onCleanup, Show } from "solid-js";

import { useNavigation } from "~/hooks/navigation";
import { getAudioContext } from "~/lib/audio/context";
import { t } from "~/lib/i18n";
import { playSound } from "~/lib/sound";

import Plate from "./ui/plate";

interface LatencyCalibrationPreviewProps {
  outputLatency: () => number;
  selected: () => boolean;
  gradient: () => string;
  layer?: number;
}

const TICK_INTERVAL_SEC = 1;
const TICK_FREQUENCY_HZ = 1000;
const TICK_DURATION_SEC = 0.05;
const PULSE_DECAY_MS = 120;
const SCHEDULER_TICK_MS = 100;
// A tick's visual pulse fires `outputLatency` ms after its sound, so with the most negative offset (-750 ms, see the
// general settings slider) the pulse is due before the sound. Ticks are scheduled at least this far ahead, leaving time
// for that early pulse; the scheduler interval is added because a tick can be picked up up to one interval late.
const MIN_TICK_LEAD_SEC = 0.8;
const SCHEDULE_LOOKAHEAD_SEC = MIN_TICK_LEAD_SEC + SCHEDULER_TICK_MS / 1000;

export default function LatencyCalibrationPreview(props: LatencyCalibrationPreviewProps) {
  const [enabled, setEnabled] = createSignal(false);
  const [pulsing, setPulsing] = createSignal(false);
  const [pressed, setPressed] = createSignal(false);

  let schedulerInterval: ReturnType<typeof setInterval> | undefined;
  let nextTickTime = 0;
  const pendingVisualTimeouts = new Set<ReturnType<typeof setTimeout>>();
  const pendingPulseDecays = new Set<ReturnType<typeof setTimeout>>();
  const liveOscillators = new Set<OscillatorNode>();

  const scheduleVisualPulse = (delayMs: number) => {
    if (delayMs < 0) delayMs = 0;
    const timeout = setTimeout(() => {
      pendingVisualTimeouts.delete(timeout);
      setPulsing(true);
      const decayTimeout = setTimeout(() => {
        pendingPulseDecays.delete(decayTimeout);
        setPulsing(false);
      }, PULSE_DECAY_MS);
      pendingPulseDecays.add(decayTimeout);
    }, delayMs);
    pendingVisualTimeouts.add(timeout);
  };

  const scheduleTick = (audioCtx: AudioContext, when: number) => {
    const osc = audioCtx.createOscillator();
    osc.type = "sine";
    osc.frequency.value = TICK_FREQUENCY_HZ;

    const envelope = audioCtx.createGain();
    envelope.gain.setValueAtTime(0, when);
    envelope.gain.linearRampToValueAtTime(0.4, when + 0.001);
    envelope.gain.exponentialRampToValueAtTime(0.0001, when + TICK_DURATION_SEC);

    osc.connect(envelope);
    envelope.connect(audioCtx.destination);
    osc.start(when);
    osc.stop(when + TICK_DURATION_SEC);

    liveOscillators.add(osc);
    osc.addEventListener("ended", () => {
      liveOscillators.delete(osc);
      try {
        osc.disconnect();
        envelope.disconnect();
      } catch {
        // Ignore — nodes may already be disconnected.
      }
    });

    const delayMs = (when - audioCtx.currentTime) * 1000 + props.outputLatency();
    scheduleVisualPulse(delayMs);
  };

  /** `reset`: also dims the pulse (not when unmounting: no signal writes while being disposed). */
  const stopMetronome = (reset = true) => {
    if (schedulerInterval !== undefined) {
      clearInterval(schedulerInterval);
      schedulerInterval = undefined;
    }
    for (const timeout of pendingVisualTimeouts) clearTimeout(timeout);
    pendingVisualTimeouts.clear();
    for (const timeout of pendingPulseDecays) clearTimeout(timeout);
    pendingPulseDecays.clear();
    for (const osc of liveOscillators) {
      try {
        osc.stop();
      } catch {
        // Already stopped.
      }
    }
    liveOscillators.clear();
    if (reset) setPulsing(false);
  };

  const startMetronome = () => {
    const audioCtx = getAudioContext();
    nextTickTime = audioCtx.currentTime + MIN_TICK_LEAD_SEC;

    const runScheduler = () => {
      while (nextTickTime < audioCtx.currentTime + SCHEDULE_LOOKAHEAD_SEC) {
        scheduleTick(audioCtx, nextTickTime);
        nextTickTime += TICK_INTERVAL_SEC;
      }
    };

    runScheduler();
    schedulerInterval = setInterval(runScheduler, SCHEDULER_TICK_MS);
  };

  const toggle = () => {
    if (enabled()) {
      stopMetronome();
      setEnabled(false);
    } else {
      setEnabled(true);
      startMetronome();
    }
    playSound("confirm");
  };

  useNavigation(() => ({
    layer: props.layer,
    enabled: props.selected(),
    actions: {
      confirm: {
        down: () => setPressed(true),
        up: () => {
          setPressed(false);
          if (props.selected()) toggle();
        },
        cancel: () => setPressed(false),
      },
    },
  }));

  onCleanup(() => {
    stopMetronome(false);
  });

  const active = () => pressed() && props.selected();

  return (
    <Plate
      as="button"
      selected={props.selected()}
      gradient={props.gradient()}
      pressed={active()}
      onClick={toggle}
      class="w-full"
      contentClass="grid grid-cols-[2fr_3fr] items-center gap-8 px-10"
    >
      <div class="truncate text-xl font-bold">
        <Show when={enabled()} fallback={t("settings.sections.general.outputLatencyPreviewStart")}>
          {t("settings.sections.general.outputLatencyPreviewStop")}
        </Show>
      </div>
      <div class="flex items-center justify-center">
        <div
          class="h-6 w-6 rounded-full bg-white transition-[opacity,transform] duration-100 ease-out"
          style={{
            opacity: pulsing() ? 1 : 0.2,
            transform: pulsing() ? "scale(1.4)" : "scale(1)",
          }}
        />
      </div>
    </Plate>
  );
}
