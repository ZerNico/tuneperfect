import type { MicState } from "@tuneperfect/webrtc/contracts/game";
import { createEffect, createMemo, createSignal, Match, on, Show, Switch } from "solid-js";
import { Portal } from "solid-js/web";
import IconCaretDown from "~icons/ph/caret-down-bold";
import IconCircleNotch from "~icons/ph/circle-notch-bold";
import IconSettings from "~icons/ph/gear-six-bold";
import IconMicrophoneSlash from "~icons/ph/microphone-slash-fill";
import IconMicrophone from "~icons/ph/microphone-stage-fill";

import PhoneTimingSheet from "~/components/phone-timing-sheet";
import Button from "~/components/ui/button";
import { t } from "~/lib/i18n";
import { usePhoneMic } from "~/lib/phone-mic";

/**
 * The phone as a microphone: it takes over the screen when a song starts with this phone's
 * player, and stays while it runs. Calm on purpose: a mic in your spot's colour that glows as it
 * hears you, the song, and what to do.
 */
export default function PhoneMicOverlay() {
  const mic = usePhoneMic();
  /** The game's state, kept through the moment it's `off` between two songs. */
  const shown = createMemo<MicState | null>((previous) => {
    const state = mic.state();
    return state && state.status !== "off" ? state : previous;
  }, null);
  const [hidden, setHidden] = createSignal(false);
  const [settingsOpen, setSettingsOpen] = createSignal(false);

  // A song starts: come up and buzz once.
  createEffect(
    on(
      () => mic.state()?.status,
      (status, previous) => {
        if (status !== "singing" || status === previous) return;
        setSettingsOpen(false);
        setHidden(false);
        navigator.vibrate?.([40, 60, 40]);
      },
    ),
  );

  const color = (shade: number) => `var(--color-${shown()?.color ?? "sky"}-${shade})`;
  const capture = mic.capture;
  const failed = () => capture() === "denied" || capture() === "unavailable";
  const compactLabel = () => {
    switch (capture()) {
      case "running":
        return t("mic.pill");
      case "needs-tap":
        return t("mic.tapTitle");
      case "denied":
        return t("mic.deniedTitle");
      case "unavailable":
        return t("mic.unavailableTitle");
      default:
        return t("mic.starting");
    }
  };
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
                onClick={() => {
                  setHidden(false);
                  if (capture() === "needs-tap") mic.tap();
                }}
                aria-live="polite"
                class="fixed inset-x-0 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-50 mx-auto flex w-fit max-w-[90vw] items-center gap-2 rounded-[12px] px-4 py-3 font-bold md:bottom-4"
                style={{ "background-image": `linear-gradient(180deg, ${color(600)}, ${color(800)})` }}
              >
                <Show when={failed()} fallback={<IconMicrophone />}>
                  <IconMicrophoneSlash />
                </Show>
                {compactLabel()}
              </button>
            }
          >
            <div
              class="fixed inset-0 z-50 flex flex-col overflow-y-auto overscroll-contain bg-[#0d0f1e] pt-[calc(1rem+env(safe-area-inset-top))] pr-[max(1.5rem,env(safe-area-inset-right))] pb-[calc(1rem+env(safe-area-inset-bottom))] pl-[max(1.5rem,env(safe-area-inset-left))] text-white"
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
                  aria-label={t("mic.settings")}
                  aria-haspopup="dialog"
                  onClick={(event) => {
                    event.stopPropagation();
                    setSettingsOpen(true);
                  }}
                  class="flex size-10 shrink-0 items-center justify-center rounded-full bg-white/10 text-xl"
                >
                  <IconSettings />
                </button>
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

              <div class="flex grow flex-col items-center justify-center gap-[min(5dvh,2.5rem)] py-4 text-center [@media(orientation:landscape)_and_(max-height:540px)]:flex-row">
                <div class="relative flex size-[min(14rem,31dvh,60vw)] shrink-0 items-center justify-center">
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
                    class="relative flex size-full items-center justify-center rounded-full text-[min(6rem,14dvh,26vw)]"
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

                <div aria-live="polite" class="flex min-h-24 max-w-sm flex-col items-center justify-center gap-2">
                  <Switch>
                    <Match when={capture() === "needs-tap"}>
                      <button type="button" class="rounded-xl bg-white px-5 py-3 text-xl font-black text-slate-900">
                        {t("mic.tapTitle")}
                      </button>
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
                    <Match when={true}>
                      <span class="text-3xl font-black">{t("mic.singingTitle")}</span>
                      <Show
                        when={mic.hint?.()}
                        fallback={<span class="text-[15px] text-white/70">{t("mic.singingHint")}</span>}
                      >
                        {(hint) => <span class="text-lg font-bold text-balance">{t(`mic.hints.${hint()}`)}</span>}
                      </Show>
                    </Match>
                  </Switch>
                </div>
              </div>

              <Show when={failed()}>
                <Button class="mx-auto w-full max-w-sm shrink-0" onClick={() => mic.tap()}>
                  {t("mic.retry")}
                </Button>
              </Show>
            </div>
          </Show>
          <PhoneTimingSheet open={settingsOpen()} onOpenChange={setSettingsOpen} color={color(400)} />
        </Portal>
      )}
    </Show>
  );
}
