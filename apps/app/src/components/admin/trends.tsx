import { createMemo, createSignal, For, Show } from "solid-js";

import type { Metric, Overview } from "~/lib/admin";
import { change, isWeekly, lastDays, type Point, toPoints } from "~/lib/chart-data";
import { cn } from "~/lib/cn";
import { t } from "~/lib/i18n";

import { Sparkline, TrendChart } from "./chart";
import { CARD, CARD_TITLE, formatDay, formatNumber } from "./format";

const METRICS = ["starts", "songs", "downloads"] as const satisfies Metric[];
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

/** Averages of seven days, so weekends don't hide the trend. Too short for that: the days as they are. */
const smooth = (values: number[]) =>
  values.length < 21 ? values : values.slice(6).map((_, index) => sum(values.slice(index, index + 7)) / 7);

/** The numbers that show whether the game grows. Picking one shows it in the chart. */
export function Trends(props: { overview: Overview; from: string; to: string }) {
  const [metric, setMetric] = createSignal<Metric>("starts");
  // Read when the chart is made: turning a phone doesn't need another height.
  const isWide = () => window.matchMedia("(min-width: 640px)").matches;
  const trend = () => props.overview.trends[metric()];
  const points = createMemo(() => toPoints(props.from, trend()));
  const weekly = () => isWeekly(trend().now.length);
  const releases = createMemo(() => {
    const [first, last] = [points()[0], points().at(-1)];
    return props.overview.releases
      .map(({ version, day }) => ({ version, date: new Date(day) }))
      .filter(({ date }) => first && last && date >= first.date && date <= last.date);
  });
  const describe = (point: Point) => {
    const day = formatDay(point.date, { weekday: "short", day: "numeric", month: "short" });
    return [
      weekly() ? t("admin.overview.weekOf", { day }) : day,
      `${t(`admin.overview.metrics.${metric()}`)}: ${formatNumber(point.now)}`,
      `${t("admin.overview.periodBefore")}: ${formatNumber(point.before)}`,
    ].join("\n");
  };

  return (
    <div class="flex min-w-0 flex-col gap-3">
      <div class="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <For each={METRICS}>
          {(name) => {
            const values = () => props.overview.trends[name];
            // Today isn't over: against a whole day it would always look like less.
            const complete = (days: number[]) => (props.to === lastDays(1).to ? days.slice(0, -1) : days);
            const difference = () => change(sum(complete(values().now)), sum(complete(values().before)));
            return (
              <button
                type="button"
                aria-pressed={metric() === name ? "true" : "false"}
                onClick={() => setMetric(name)}
                class={cn(
                  CARD,
                  "flex min-w-0 cursor-pointer flex-col text-left ring-1 ring-transparent transition-colors ring-inset hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white max-sm:last:col-span-2",
                  metric() === name && "bg-white/13 ring-white/25 hover:bg-white/13",
                )}
              >
                <span class="text-white/70">{t(`admin.overview.metrics.${name}`)}</span>
                <span class="text-2xl font-black tabular-nums">{formatNumber(sum(values().now))}</span>
                <span class={cn("mb-2 text-sm text-white/60", (difference() ?? 0) > 0 && "text-green-400")}>
                  <Show when={difference() !== null} fallback={t("admin.overview.nothingBefore")}>
                    {t("admin.overview.versusBefore", {
                      change: `${difference()! > 0 ? "+" : ""}${difference()}%`,
                    })}
                  </Show>
                </span>
                <span class="mt-auto block">
                  <Sparkline values={smooth(values().now)} label={t(`admin.overview.metrics.${name}`)} />
                </span>
              </button>
            );
          }}
        </For>
      </div>
      <section class={CARD}>
        <h2 class={CARD_TITLE}>{t(`admin.overview.metrics.${metric()}`)}</h2>
        <p class="mb-2 text-sm text-white/55">
          {[metric() === "downloads" && t("admin.overview.aboutDownloads"), weekly() && t("admin.overview.weekly")]
            .filter(Boolean)
            .join(" ")}
        </p>
        <Show
          when={points().length > 1}
          fallback={<p class="py-10 text-center text-white/45">{t("admin.overview.oneDay")}</p>}
        >
          <TrendChart
            points={points()}
            releases={releases()}
            label={t(`admin.overview.metrics.${metric()}`)}
            formatDate={(date) => formatDay(date, { day: "numeric", month: "short" })}
            describe={describe}
            height={isWide() ? 280 : 230}
            labels={isWide() ? 7 : 4}
          />
        </Show>
        <p class="mt-1 flex gap-4 text-sm text-white/60">
          <span class="flex items-center gap-2">
            <span class="w-4 border-t-[2.5px] border-cyan-400" />
            {t("admin.overview.thisPeriod")}
          </span>
          <span class="flex items-center gap-2">
            <span class="w-4 border-t-2 border-dotted border-white/60" />
            {t("admin.overview.periodBefore")}
          </span>
        </p>
      </section>
    </div>
  );
}
