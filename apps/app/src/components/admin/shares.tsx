import type { JSX } from "@solidjs/web";
import { createMemo, For, Show } from "solid-js";

import { t } from "~/lib/i18n";
import { MIN_TRIES } from "~/lib/reliability";

import { CARD, CARD_TITLE, formatNumber, formatPercent } from "./format";

export interface Share {
  label: string;
  count: number;
}

interface SharesProps {
  title: string;
  /** What the percentages are of. */
  of: string;
  shares: Share[];
  /** What all of them are a share of. The rows may add up to more, a song can be a duet from the queue. */
  total: number;
  sorted?: boolean;
}

/** How many of all chose something, as thin bars. */
export function Shares(props: SharesProps) {
  const rows = createMemo(() => (props.sorted ? props.shares.toSorted((a, b) => b.count - a.count) : props.shares));
  const share = (count: number) => Math.min(1, count / props.total);

  return (
    <Card title={props.title} subtitle={props.of} total={props.total}>
      <ul class="mt-3 flex flex-col gap-3">
        <For each={rows()} keyed={(row) => row.label}>
          {(row) => (
            <li title={formatNumber(row().count)}>
              <span class="mb-1.5 flex justify-between gap-3">
                <span>{row().label}</span>
                <span class="font-bold tabular-nums">{formatPercent(share(row().count))}</span>
              </span>
              <span class="block h-1.5 overflow-hidden rounded-[3px] bg-white/8">
                <span
                  class="block h-full rounded-[3px] bg-cyan-600"
                  style={{ width: `${share(row().count) * 100}%` }}
                />
              </span>
            </li>
          )}
        </For>
      </ul>
    </Card>
  );
}

/** Steps that have an order, side by side. */
export function Steps(props: Omit<SharesProps, "sorted">) {
  const highest = createMemo(() => Math.max(1, ...props.shares.map((step) => step.count)));

  return (
    <Card title={props.title} subtitle={props.of} total={props.total}>
      <ol class="mt-3 flex h-36 items-end gap-2">
        <For each={props.shares} keyed={(step) => step.label}>
          {(step) => (
            <li
              class="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1"
              title={formatNumber(step().count)}
            >
              <span class="text-[length:12px] font-bold tabular-nums">
                {formatPercent(Math.min(1, step().count / props.total))}
              </span>
              <span
                class="min-h-0.5 w-full max-w-9 rounded-[5px] bg-cyan-600"
                style={{ height: `${(step().count / highest()) * 70}%` }}
              />
              <span class="text-[length:12px] whitespace-nowrap text-white/55">{step().label}</span>
            </li>
          )}
        </For>
      </ol>
    </Card>
  );
}

function Card(props: { title: string; subtitle: string; total: number; children: JSX.Element }) {
  return (
    <section class={CARD}>
      <h2 class={CARD_TITLE}>{props.title}</h2>
      <p class="text-sm text-white/55">{props.subtitle}</p>
      <Show when={props.total >= MIN_TRIES} fallback={<p class="mt-3 text-white/45">{t("admin.overview.tooFew")}</p>}>
        {props.children}
      </Show>
    </section>
  );
}
