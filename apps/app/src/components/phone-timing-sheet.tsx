import { DEFAULT_PHONE_DELAY_MS, MAX_PHONE_DELAY_MS, PHONE_DELAY_STEP_MS } from "@tuneperfect/webrtc/contracts/game";
import IconReset from "~icons/ph/arrow-counter-clockwise-bold";
import IconMinus from "~icons/ph/minus-bold";
import IconPlus from "~icons/ph/plus-bold";

import Button from "~/components/ui/button";
import Sheet from "~/components/ui/sheet";
import { t } from "~/lib/i18n";
import { phoneTiming } from "~/lib/phone-timing";

export default function PhoneTimingSheet(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  color?: string;
}) {
  const { delay, change } = phoneTiming;
  const stepButton =
    "flex size-12 shrink-0 cursor-pointer items-center justify-center rounded-xl bg-white/10 text-xl transition-colors active:bg-white/20 disabled:opacity-30";
  return (
    <Sheet aboveOverlay open={props.open} onOpenChange={props.onOpenChange} title={t("mic.settings")}>
      <div class="flex flex-col gap-5 pt-1 [@media(max-height:500px)]:gap-2">
        <div class="flex items-center justify-between gap-4">
          <button
            type="button"
            class={stepButton}
            aria-label={t("mic.decrease")}
            disabled={delay() === 0}
            onClick={() => change(delay() - PHONE_DELAY_STEP_MS)}
          >
            <IconMinus />
          </button>
          <div class="text-center">
            <div class="text-sm font-bold text-white/65">{t("mic.delay")}</div>
            <output class="text-4xl font-black tabular-nums">
              {delay()} <span class="text-xl text-white/70">ms</span>
            </output>
          </div>
          <button
            type="button"
            class={stepButton}
            aria-label={t("mic.increase")}
            disabled={delay() === MAX_PHONE_DELAY_MS}
            onClick={() => change(delay() + PHONE_DELAY_STEP_MS)}
          >
            <IconPlus />
          </button>
        </div>
        <div>
          <input
            type="range"
            min={0}
            max={MAX_PHONE_DELAY_MS}
            step={PHONE_DELAY_STEP_MS}
            value={delay()}
            aria-label={t("mic.delay")}
            aria-valuetext={`${delay()} ms`}
            onInput={(event) => change(event.currentTarget.valueAsNumber)}
            class="block h-9 w-full cursor-pointer"
            style={{ "accent-color": props.color ?? "var(--accent-from)" }}
          />
          <div class="flex justify-between text-xs font-bold text-white/60 tabular-nums" aria-hidden="true">
            <span>0 ms</span>
            <span>{MAX_PHONE_DELAY_MS} ms</span>
          </div>
        </div>
        <p class="text-[15px] leading-relaxed text-white/80 [@media(max-height:500px)]:text-sm">
          {t("mic.timingHint")}
        </p>
        <Button
          class="w-full"
          disabled={delay() === DEFAULT_PHONE_DELAY_MS}
          onClick={() => change(DEFAULT_PHONE_DELAY_MS)}
        >
          <IconReset />
          {t("mic.resetDelay", { delay: DEFAULT_PHONE_DELAY_MS })}
        </Button>
      </div>
    </Sheet>
  );
}
