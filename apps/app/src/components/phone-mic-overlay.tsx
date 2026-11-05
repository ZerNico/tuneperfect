import type { MicState } from "@tuneperfect/webrtc/contracts/game";
import { createEffect, createMemo, createSignal, Match, on, Show, Switch } from "solid-js";
import { Portal } from "solid-js/web";
import IconCaretDown from "~icons/ph/caret-down-bold";
import IconCircleNotch from "~icons/ph/circle-notch-bold";
import IconMicrophoneSlash from "~icons/ph/microphone-slash-fill";
import IconMicrophone from "~icons/ph/microphone-stage-fill";

import Button from "~/components/ui/button";
import { t } from "~/lib/i18n";
import { usePhoneMic } from "~/lib/phone-mic";

/**
 * The phone as a microphone: it takes over the screen when the game picks this phone's player
 * (in the song setup, or a party game's duel), and stays while the song runs. Calm on purpose: a
 * mic in your spot's colour that glows as it hears you, the song, and what to do.
 */
export default function PhoneMicOverlay() {
  const mic = usePhoneMic();
  /** The game's state, kept through the moment it's `off` between the setup and the song. */
  const shown = createMemo<MicState | null>((previous) => {
    const state = mic.state();
    return state && state.status !== "off" ? state : previous;
  }, null);
  const [hidden, setHidden] = createSignal(false);

  // Picked, or the song starts: come back up (and buzz once when picked).
  createEffect(
    on(
      () => mic.state()?.status,
      (status, previous) => {
        if (status !== "picked" && status !== "singing") return;
        if (status !== previous) setHidden(false);
        if (!previous || previous === "off") navigator.vibrate?.([40, 60, 40]);
      },
    ),
  );

  const color = (shade: number) => `var(--color-${shown()?.color ?? "sky"}-${shade})`;
  const capture = mic.capture;
  const failed = () => capture() === "denied" || capture() === "unavailable";
  /** 0–1, eased so speaking voice already shows and loud singing doesn't jump. */
  const glow = () => Math.min(1, Math.sqrt(mic.level() * 3));

  return (
    <Show when={mic.active() && shown()}>
      {(state) => (
        <Portal>
          <Show
            when={!hidden()}
            fallback={
              <button
                type="button"
                onClick={() => setHidden(false)}
                class="fixed inset-x-0 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-50 mx-auto flex w-fit items-center gap-2 rounded-[12px] px-4 py-3 font-bold shadow-lg"
                style={{ "background-image": `linear-gradient(180deg, ${color(500)}, ${color(700)})` }}
              >
                <IconMicrophone />
                {t("mic.pill")}
              </button>
            }
          >
            <div
              class="fixed inset-0 z-50 flex flex-col bg-[#0d0f1e] px-6 pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(2rem+env(safe-area-inset-bottom))] text-white"
              style={{
                "background-image": `radial-gradient(circle at 50% 42%, color-mix(in oklch, ${color(500)} 32%, transparent), transparent 65%)`,
              }}
              onClick={() => capture() === "needs-tap" && mic.tap()}
            >
              <header class="flex items-start gap-3">
                <div class="flex min-w-0 grow flex-col">
                  <span class="truncate text-lg font-black">{state().song?.title}</span>
                  <Show when={state().song?.artist}>
                    <span class="truncate text-[15px] text-white/60">{state().song?.artist}</span>
                  </Show>
                </div>
                <button
                  type="button"
                  aria-label={t("mic.hide")}
                  onClick={(event) => {
                    event.stopPropagation();
                    setHidden(true);
                  }}
                  class="flex size-10 shrink-0 items-center justify-center rounded-full bg-white/10 text-lg"
                >
                  <IconCaretDown />
                </button>
              </header>

              <div class="flex grow flex-col items-center justify-center gap-10 text-center">
                <div class="relative flex size-56 items-center justify-center">
                  {/* A soft halo that swells as the mic hears you. */}
                  <span
                    class="absolute inset-0 rounded-full blur-2xl transition-[transform,opacity] duration-150 ease-out"
                    style={{
                      "background-color": color(400),
                      transform: `scale(${0.85 + glow() * 0.4})`,
                      opacity: capture() === "running" ? 0.25 + glow() * 0.55 : 0.15,
                    }}
                    aria-hidden="true"
                  />
                  <span
                    class="relative flex size-full items-center justify-center rounded-full text-8xl"
                    style={{ "background-image": `linear-gradient(180deg, ${color(400)}, ${color(700)})` }}
                  >
                    <Switch fallback={<IconMicrophone />}>
                      <Match when={capture() === "starting"}>
                        <IconCircleNotch class="animate-spin text-6xl" />
                      </Match>
                      <Match when={failed()}>
                        <IconMicrophoneSlash class="text-white/70" />
                      </Match>
                    </Switch>
                  </span>
                </div>

                <div class="flex min-h-24 flex-col items-center gap-2">
                  <Switch>
                    <Match when={capture() === "needs-tap"}>
                      <span class="text-3xl font-black">{t("mic.tapTitle")}</span>
                      <span class="text-[15px] text-white/70">{t("mic.tapHint")}</span>
                    </Match>
                    <Match when={capture() === "denied"}>
                      <span class="text-3xl font-black">{t("mic.deniedTitle")}</span>
                      <span class="text-[15px] text-white/70">{t("mic.deniedHint")}</span>
                    </Match>
                    <Match when={capture() === "unavailable"}>
                      <span class="text-3xl font-black">{t("mic.unavailableTitle")}</span>
                      <span class="text-[15px] text-white/70">{t("mic.unavailableHint")}</span>
                    </Match>
                    <Match when={capture() === "starting" || capture() === "idle"}>
                      <span class="text-3xl font-black">{t("mic.starting")}</span>
                    </Match>
                    <Match when={state().status === "singing"}>
                      <span class="text-3xl font-black">{t("mic.singingTitle")}</span>
                      <span class="text-[15px] text-white/70">{t("mic.singingHint")}</span>
                    </Match>
                    <Match when={true}>
                      <span class="text-3xl font-black">{t("mic.pickedTitle")}</span>
                      <span class="text-[15px] text-white/70">{t("mic.pickedHint")}</span>
                    </Match>
                  </Switch>
                </div>
              </div>

              <Show when={failed()}>
                <Button class="w-full" onClick={() => mic.tap()}>
                  {t("mic.retry")}
                </Button>
              </Show>
            </div>
          </Show>
        </Portal>
      )}
    </Show>
  );
}
