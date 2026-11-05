import { createFileRoute } from "@tanstack/solid-router";
import { createEffect, createSignal, Match, Show, Switch } from "solid-js";
import IconCheckCircle from "~icons/ph/check-circle-fill";
import IconCircleNotch from "~icons/ph/circle-notch-bold";
import IconMicrophoneSlash from "~icons/ph/microphone-slash-fill";
import IconMicrophone from "~icons/ph/microphone-stage-fill";

import PageHeader from "~/components/page-header";
import { Notice } from "~/components/remote/remote-panel";
import Button from "~/components/ui/button";
import { t } from "~/lib/i18n";
import { usePhoneMic } from "~/lib/phone-mic";

export const Route = createFileRoute("/_auth/_lobby/_connected/mic")({
  component: MicComponent,
});

const NOTE_NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];

/** "A4" for 440 Hz. */
function noteName(hz: number) {
  const midi = Math.round(69 + 12 * Math.log2(hz / 440));
  return `${NOTE_NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
}

/** How long a pitch has to hold before "sounds good": a cough or a tap on the phone isn't singing. */
const HEARD_AFTER_MS = 400;

function MicComponent() {
  const mic = usePhoneMic();
  const status = () => mic.state()?.status;
  const color = () => mic.state()?.color ?? null;
  const running = () => mic.capture() === "running";
  const singer = () => running() && (status() === "ready" || status() === "singing");

  // A pitch held for a moment: the check that the microphone hears you.
  const [heard, setHeard] = createSignal(false);
  let pitchSince: number | undefined;
  createEffect(() => {
    const hz = mic.hz();
    if (!running()) {
      pitchSince = undefined;
      setHeard(false);
      return;
    }
    if (hz <= 0) {
      pitchSince = undefined;
      return;
    }
    pitchSince ??= performance.now();
    if (performance.now() - pitchSince >= HEARD_AFTER_MS) setHeard(true);
  });

  const accent = (shade: number) => (color() ? `var(--color-${color()}-${shade})` : undefined);

  return (
    <main class="mx-auto flex w-full max-w-md grow flex-col gap-6 px-6 pt-4 pb-8">
      <PageHeader back={{ to: "/", label: t("lobby.title") }} title={t("mic.title")} />

      <Switch>
        <Match when={mic.supported() === false}>
          <Notice title={t("mic.unsupported")} />
        </Match>
        <Match when={status() === "disabled"}>
          <Notice title={t("mic.disabled")} />
        </Match>
        <Match when={mic.supported()}>
          <div class="flex grow flex-col items-center justify-center gap-8 text-center">
            <button
              type="button"
              aria-label={running() ? t("mic.title") : t("mic.start")}
              disabled={running() || mic.capture() === "starting"}
              onClick={() => void mic.start()}
              class="relative flex size-52 cursor-pointer items-center justify-center rounded-full text-7xl transition-[scale,background-color] duration-200 active:scale-[0.97] disabled:cursor-default disabled:active:scale-100"
              classList={{ "bg-white/10": !singer() }}
              style={{
                "background-image": singer() ? `linear-gradient(180deg, ${accent(400)}, ${accent(700)})` : undefined,
                // A soft glow in your colour, like the selected cards in the game.
                "box-shadow": singer() ? `0 0 64px -8px ${accent(500)}` : undefined,
              }}
            >
              {/* The level: a ring that grows with how loud the microphone hears you. */}
              <span
                class="pointer-events-none absolute inset-0 rounded-full border-4 transition-transform duration-75 ease-out"
                style={{
                  "border-color": accent(300) ?? "rgb(255 255 255 / 0.5)",
                  transform: `scale(${1 + Math.min(1, mic.level() * 2.5) * 0.18})`,
                  opacity: running() ? 1 : 0,
                }}
                aria-hidden="true"
              />
              <Switch fallback={<IconMicrophone />}>
                <Match when={mic.capture() === "starting"}>
                  <IconCircleNotch class="animate-spin" />
                </Match>
                <Match when={mic.capture() === "denied" || mic.capture() === "unavailable"}>
                  <IconMicrophoneSlash class="text-white/60" />
                </Match>
                <Match when={running() && mic.hz() > 0}>
                  <span class="text-6xl font-black tabular-nums">{noteName(mic.hz())}</span>
                </Match>
              </Switch>
            </button>

            <div class="flex min-h-28 flex-col items-center gap-2">
              <Switch
                fallback={
                  <>
                    <span class="text-2xl font-bold">{t("mic.offTitle")}</span>
                    <span class="text-[15px] text-white/60">{t("mic.offHint")}</span>
                  </>
                }
              >
                <Match when={mic.capture() === "starting"}>
                  <span class="text-2xl font-bold">{t("mic.starting")}</span>
                </Match>
                <Match when={mic.capture() === "denied"}>
                  <span class="text-2xl font-bold">{t("mic.deniedTitle")}</span>
                  <span class="text-[15px] text-white/60">{t("mic.deniedHint")}</span>
                </Match>
                <Match when={mic.capture() === "unavailable"}>
                  <span class="text-2xl font-bold">{t("mic.unavailableTitle")}</span>
                  <span class="text-[15px] text-white/60">{t("mic.unavailableHint")}</span>
                </Match>
                <Match when={running() && status() === "full"}>
                  <span class="text-2xl font-bold">{t("mic.fullTitle")}</span>
                  <span class="text-[15px] text-white/60">{t("mic.fullHint")}</span>
                </Match>
                <Match when={running() && status() === "singing"}>
                  <span class="text-2xl font-bold">{t("mic.singingTitle")}</span>
                  <span class="text-[15px] text-white/60">{t("mic.singingHint")}</span>
                </Match>
                <Match when={running()}>
                  <span class="text-2xl font-bold">{t("mic.readyTitle")}</span>
                  <span class="text-[15px] text-white/60">{t("mic.readyHint")}</span>
                  <span class="mt-2 flex items-center gap-1.5 text-[15px] font-bold">
                    <Show when={heard()} fallback={<span class="text-white/60">{t("mic.tryIt")}</span>}>
                      <IconCheckCircle class="text-green-400" />
                      {t("mic.heard")}
                    </Show>
                  </span>
                </Match>
              </Switch>
            </div>

            <Switch>
              <Match when={running()}>
                <Button class="w-full" onClick={() => mic.stop()}>
                  {t("mic.stop")}
                </Button>
              </Match>
              <Match when={mic.capture() === "denied" || mic.capture() === "unavailable"}>
                <Button class="w-full" intent="gradient" onClick={() => void mic.start()}>
                  {t("mic.retry")}
                </Button>
              </Match>
              <Match when={mic.capture() === "idle"}>
                <Button class="w-full" intent="gradient" onClick={() => void mic.start()}>
                  {t("mic.start")}
                </Button>
              </Match>
            </Switch>
          </div>
        </Match>
      </Switch>
    </main>
  );
}
