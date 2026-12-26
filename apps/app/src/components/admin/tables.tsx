import { createMemo, For, Show } from "solid-js";

import { cn } from "~/lib/cn";
import { t } from "~/lib/i18n";
import { MIN_TRIES, rate, type Reliability, sortReliability } from "~/lib/reliability";

import { eventName } from "./event-name";
import { CARD, formatNumber, formatPercent } from "./format";

const CELL = "border-t border-white/10 py-2.5 pl-3 text-right tabular-nums";
const HEAD = "pb-2 pl-3 text-right text-sm font-normal text-white/55";

const TooFew = () => <span class="text-sm font-normal text-white/45">{t("admin.overview.tooFew")}</span>;

export function ReliabilityTable(props: { rows: Reliability[] }) {
  const rows = createMemo(() => sortReliability(props.rows));

  return (
    <section class={CARD}>
      <table class="w-full">
        <caption class="mb-3 text-left text-lg font-bold">{t("admin.overview.reliability")}</caption>
        <thead>
          <tr>
            <th class="pb-2">
              <span class="sr-only">{t("admin.overview.what")}</span>
            </th>
            <th class={HEAD}>{t("admin.overview.failed")}</th>
            <th class={cn(HEAD, "max-sm:hidden")}>{t("admin.overview.tries")}</th>
            <th class={cn(HEAD, "max-sm:hidden")}>{t("admin.overview.before")}</th>
            <th class={HEAD}>{t("admin.overview.worked")}</th>
          </tr>
        </thead>
        <tbody>
          <For each={rows()} keyed={(row) => row.event}>
            {(row) => {
              const now = () => rate(row());
              const before = () => rate(row().before);
              return (
                <tr>
                  <td class="border-t border-white/10 py-2.5">{eventName(row().event)}</td>
                  <td class={cn(CELL, "text-white/70")}>{formatNumber(row().failed)}</td>
                  <td class={cn(CELL, "text-white/70 max-sm:hidden")}>{formatNumber(row().failed + row().worked)}</td>
                  <td class={cn(CELL, "text-white/70 max-sm:hidden")}>
                    {before() === null ? "" : formatPercent(before()!)}
                  </td>
                  <td class={cn(CELL, "font-bold", now() !== null && now()! < 0.9 && "text-yellow-400")}>
                    <Show when={now() !== null} fallback={<TooFew />}>
                      {formatPercent(now()!)}
                    </Show>
                  </td>
                </tr>
              );
            }}
          </For>
        </tbody>
      </table>
    </section>
  );
}

export function Versions(props: { versions: { version: string; starts: number; withError: number }[] }) {
  return (
    <section class={CARD}>
      <table class="w-full">
        <caption class="mb-3 text-left text-lg font-bold">{t("admin.overview.versions")}</caption>
        <thead>
          <tr>
            <th class="pb-2">
              <span class="sr-only">{t("admin.overview.version")}</span>
            </th>
            <th class={HEAD}>{t("admin.overview.starts")}</th>
            <th class={HEAD}>{t("admin.overview.withError")}</th>
          </tr>
        </thead>
        <tbody>
          <For
            each={props.versions}
            keyed={(version) => version.version}
            fallback={
              <tr>
                <td colspan={3} class="border-t border-white/10 py-2.5 text-white/60">
                  {t("admin.overview.noStarts")}
                </td>
              </tr>
            }
          >
            {(version) => (
              <tr>
                <td class="border-t border-white/10 py-2.5 font-bold">{version().version}</td>
                <td class={CELL}>{formatNumber(version().starts)}</td>
                <td class={CELL}>
                  {formatNumber(version().withError)}
                  <span class="ml-2 text-white/60">
                    <Show when={version().starts >= MIN_TRIES} fallback={<TooFew />}>
                      {formatPercent(version().withError / version().starts)}
                    </Show>
                  </span>
                </td>
              </tr>
            )}
          </For>
        </tbody>
      </table>
    </section>
  );
}
