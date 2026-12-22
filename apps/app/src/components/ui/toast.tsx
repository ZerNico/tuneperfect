import { Dynamic } from "@solidjs/web";
import { Toast, ToastClose, ToastDescription, ToastRegion as UiToastRegion, ToastTitle } from "@ui-sdk/solid/toast";
import CircleCheck from "~icons/ph/check-circle-fill";
import Info from "~icons/ph/info-fill";
import CircleAlert from "~icons/ph/warning-circle-fill";
import X from "~icons/ph/x-bold";
import CircleX from "~icons/ph/x-circle-fill";

import { cn } from "~/lib/cn";
import { t } from "~/lib/i18n";

// Full class names (not built at runtime) so Tailwind picks them up.
const INTENTS = {
  success: { icon: CircleCheck, tint: "var(--color-green-400)", color: "text-green-400" },
  error: { icon: CircleX, tint: "var(--color-red-400)", color: "text-red-400" },
  info: { icon: Info, tint: "var(--color-sky-400)", color: "text-sky-400" },
  warning: { icon: CircleAlert, tint: "var(--color-yellow-400)", color: "text-yellow-400" },
} as const;

type Intent = keyof typeof INTENTS;

const intentOf = (type: string): Intent => (type in INTENTS ? (type as Intent) : "info");

/**
 * Top of the screen, clear of the header's content; full width on phones, a column on desktop. Same look as the
 * game's notifications: dark card, intent icon with a soft wash of its colour. Newer toasts stack in front.
 */
export function ToastRegion() {
  return (
    <UiToastRegion
      side="top"
      align="end"
      maxVisible={5}
      class="fixed top-0 right-0 z-20 box-content h-(--toast-front-height) w-full max-w-sm p-3 pt-[max(0.75rem,env(safe-area-inset-top))] data-expanded:h-[calc(var(--toast-stack-height)+(var(--toast-count)-1)*0.5rem)]"
    >
      {(item) => (
        <Toast
          class={cn(
            "absolute inset-x-3 top-[max(0.75rem,env(safe-area-inset-top))] h-(--toast-height) select-none",
            "z-[calc(100-var(--toast-index))] translate-x-(--toast-swipe-x,0px) translate-y-[calc(var(--toast-index)*0.5rem)] scale-[calc(1-var(--toast-index)*0.05)]",
            "transition-[translate,scale,height] duration-300 ease-out",
            "not-data-front:not-data-expanded:h-(--toast-front-height)",
            "data-expanded:translate-y-[calc(var(--toast-offset)+var(--toast-index)*0.5rem)] data-expanded:scale-100",
            "data-starting-style:-translate-y-full data-swiping:transition-none",
          )}
        >
          {/* Fades here and not on the toast: inside a fading parent the blur only appears afterwards. */}
          <div
            class="flex items-start gap-3 overflow-hidden rounded-[16px] bg-black/75 p-3 pl-4 text-white ring-1 ring-white/10 backdrop-blur-md transition-opacity duration-300 ease-out ring-inset in-data-ending-style:opacity-0 in-data-starting-style:opacity-0"
            style={{
              "background-image": `radial-gradient(circle at 24px 24px, color-mix(in oklch, ${INTENTS[intentOf(item.type)].tint} 28%, transparent), transparent 140px)`,
            }}
          >
            <div class={cn("shrink-0 pt-0.5 text-2xl", INTENTS[intentOf(item.type)].color)}>
              <Dynamic component={INTENTS[intentOf(item.type)].icon} />
            </div>
            <div class="flex min-w-0 grow flex-col gap-0.5">
              <ToastTitle class="font-bold" />
              <ToastDescription class="text-sm text-white/85" />
            </div>
            <ToastClose
              aria-label={t("common.close")}
              class="shrink-0 cursor-pointer p-1 text-white/60 transition-colors hover:text-white"
            >
              <X />
            </ToastClose>
          </div>
        </Toast>
      )}
    </UiToastRegion>
  );
}
