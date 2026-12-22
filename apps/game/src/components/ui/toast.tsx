import { Dynamic } from "@solidjs/web";
import { Toast, ToastClose, ToastDescription, ToastRegion as UiToastRegion, ToastTitle } from "@ui-sdk/solid/toast";
import CircleCheck from "~icons/ph/check-circle-fill";
import Info from "~icons/ph/info-fill";
import CircleAlert from "~icons/ph/warning-circle-fill";
import X from "~icons/ph/x-bold";
import CircleX from "~icons/ph/x-circle-fill";

import { cn } from "~/lib/cn";

// Full class names (not built at runtime) so Tailwind picks them up.
const INTENTS = {
  success: { icon: CircleCheck, tint: "var(--color-green-400)", color: "text-green-400" },
  error: { icon: CircleX, tint: "var(--color-red-400)", color: "text-red-400" },
  info: { icon: Info, tint: "var(--color-sky-400)", color: "text-sky-400" },
  warning: { icon: CircleAlert, tint: "var(--color-yellow-400)", color: "text-yellow-400" },
} as const;

type Intent = keyof typeof INTENTS;

const intentOf = (type: string): Intent => (type in INTENTS ? (type as Intent) : "info");

/** Top right of the game, newest in front: dark card, intent icon with a soft wash of its colour. */
export function ToastRegion() {
  return (
    <UiToastRegion
      side="top"
      align="end"
      maxVisible={5}
      class="pointer-events-none absolute top-4 right-4 z-10 h-(--toast-front-height) w-[26cqw] data-expanded:h-[calc(var(--toast-stack-height)+(var(--toast-count)-1)*0.5rem)]"
    >
      {(item) => (
        <Toast
          class={cn(
            "pointer-events-auto absolute inset-x-0 top-0 h-(--toast-height) select-none",
            "z-[calc(100-var(--toast-index))] translate-x-(--toast-swipe-x,0px) translate-y-[calc(var(--toast-index)*0.5rem)] scale-[calc(1-var(--toast-index)*0.05)]",
            "transition-[translate,scale,height] duration-300 ease-out",
            "not-data-front:not-data-expanded:h-(--toast-front-height)",
            "data-expanded:translate-y-[calc(var(--toast-offset)+var(--toast-index)*0.5rem)] data-expanded:scale-100",
            "data-starting-style:translate-x-full data-swiping:transition-none",
          )}
        >
          {/* Fades here and not on the toast: inside a fading parent the blur only appears afterwards. */}
          <div
            class="flex items-start gap-3 overflow-hidden rounded-[1cqw] bg-black/75 p-3 pl-4 text-white ring-1 ring-white/10 backdrop-blur-md transition-opacity duration-300 ease-out ring-inset in-data-ending-style:opacity-0 in-data-starting-style:opacity-0"
            style={{
              // A soft wash of the intent colour behind the icon.
              "background-image": `radial-gradient(circle at 1.4cqw 1.4cqw, color-mix(in oklch, ${INTENTS[intentOf(item.type)].tint} 28%, transparent), transparent 9cqw)`,
            }}
          >
            <div class={cn("shrink-0 pt-0.5 text-2xl", INTENTS[intentOf(item.type)].color)}>
              <Dynamic component={INTENTS[intentOf(item.type)].icon} />
            </div>
            <div class="flex min-w-0 grow flex-col gap-0.5">
              <ToastTitle class="text-lg font-bold" />
              <ToastDescription class="text-base text-white/85" />
            </div>
            <ToastClose class="shrink-0 cursor-pointer p-1 text-white/60 transition-colors hover:text-white">
              <X />
            </ToastClose>
          </div>
        </Toast>
      )}
    </UiToastRegion>
  );
}
