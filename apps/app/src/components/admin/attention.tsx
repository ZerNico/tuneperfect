import type { JSX } from "@solidjs/web";
import { Link } from "@tanstack/solid-router";
import { createMemo, For, Show } from "solid-js";
import IconWarning from "~icons/ph/warning-bold";

import { cn } from "~/lib/cn";
import { t } from "~/lib/i18n";
import { attention, type Reliability } from "~/lib/reliability";

import { eventName } from "./event-name";
import { formatNumber } from "./format";

/** What to look at first, if there is anything. */
export function Attention(props: { errors: { new: number; returned: number }; reliability: Reliability[] }) {
  const unreliable = createMemo(() => attention(props.reliability));

  return (
    <Show when={props.errors.new + props.errors.returned + unreliable().length > 0}>
      <ul class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Show when={props.errors.returned > 0}>
          <Hint title={t("admin.overview.returnedErrors", { count: props.errors.returned })} errors />
        </Show>
        <Show when={props.errors.new > 0}>
          <Hint title={t("admin.overview.newErrors", { count: props.errors.new })} errors />
        </Show>
        <For each={unreliable()} keyed={(row) => row.event}>
          {(row) => (
            <Hint title={eventName(row().event)}>
              {t("admin.overview.failedOf", {
                failed: formatNumber(row().failed),
                tries: formatNumber(row().failed + row().worked),
              })}
            </Hint>
          )}
        </For>
      </ul>
    </Show>
  );
}

function Hint(props: { title: string; errors?: boolean; children?: JSX.Element }) {
  const content = () => (
    <>
      <IconWarning class="shrink-0 text-xl text-yellow-400" />
      <span class="flex min-w-0 flex-col">
        <span class="font-bold">{props.title}</span>
        <span class="text-sm text-white/60">{props.errors ? t("admin.overview.lastWeek") : props.children}</span>
      </span>
    </>
  );
  const card = "flex h-full items-center gap-3 rounded-[14px] bg-yellow-400/12 px-4 py-3";

  return (
    <li>
      <Show when={props.errors} fallback={<div class={card}>{content()}</div>}>
        <Link to="/admin/errors" class={cn(card, "transition-colors hover:bg-yellow-400/18")}>
          {content()}
        </Link>
      </Show>
    </li>
  );
}
