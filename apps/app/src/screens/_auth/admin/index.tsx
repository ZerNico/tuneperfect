import { useQuery } from "@tanstack/solid-query";
import { getRouteApi, Link } from "@tanstack/solid-router";
import { createMemo, For, Show } from "solid-js";

import { Attention } from "~/components/admin/attention";
import { formatDay } from "~/components/admin/format";
import { ReliabilityTable, Versions } from "~/components/admin/tables";
import { Trends } from "~/components/admin/trends";
import { Usage } from "~/components/admin/usage";
import PageHeader from "~/components/page-header";
import QueryBoundary from "~/components/query-boundary";
import { lastDays } from "~/lib/chart-data";
import { cn } from "~/lib/cn";
import { t } from "~/lib/i18n";
import { client } from "~/lib/orpc";

const route = getRouteApi("/_auth/admin/");

const RANGES = [7, 28, 84, 364] as const;
const DEFAULT_RANGE = 28;

export default function OverviewScreen() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const custom = () => search().from !== undefined && search().to !== undefined;
  // One string, so a new search object for the same days doesn't load them again.
  const range = createMemo(() => {
    const { from, to, days } = search();
    const { from: first, to: last } = from && to ? { from, to } : lastDays(days ?? DEFAULT_RANGE);
    return `${first} ${last}`;
  });
  const dates = () => {
    const [from, to] = range().split(" ") as [string, string];
    return { from, to };
  };
  const pick = (from: string, to: string) => void navigate({ search: { from, to } });

  const tab = (active: boolean) =>
    cn(
      "rounded-[9px] px-2 py-2 text-[length:14px] font-bold whitespace-nowrap text-white/60 transition-colors hover:text-white sm:px-4 sm:text-[length:16px]",
      active && "bg-white/15 text-white",
    );

  return (
    <main class="mx-auto flex w-full max-w-6xl grow flex-col px-6 pt-4 pb-8">
      <PageHeader title={t("admin.overview.title")} />
      <div class="mb-4 flex flex-wrap items-center gap-3">
        <nav class="flex max-w-full overflow-x-auto rounded-[12px] bg-white/7 p-1">
          <For each={RANGES}>
            {(days) => {
              const active = () => !custom() && (search().days ?? DEFAULT_RANGE) === days;
              return (
                <Link
                  from="/admin/"
                  to="/admin"
                  search={{ days }}
                  aria-current={active() ? "page" : undefined}
                  class={tab(active())}
                >
                  {t(`admin.overview.days.${days}`)}
                </Link>
              );
            }}
          </For>
          <Link
            from="/admin/"
            to="/admin"
            search={dates()}
            aria-current={custom() ? "page" : undefined}
            class={tab(custom())}
          >
            {t("admin.overview.custom")}
          </Link>
        </nav>
        <Show
          when={custom()}
          fallback={
            <p class="text-sm text-white/60">
              {t("admin.overview.range", { from: formatDay(dates().from), to: formatDay(dates().to) })}
            </p>
          }
        >
          <DateInput
            label={t("admin.overview.from")}
            value={dates().from}
            min="2026-01-01"
            max={dates().to}
            onChange={(day) => pick(day, dates().to)}
          />
          <DateInput
            label={t("admin.overview.to")}
            value={dates().to}
            min={dates().from}
            max={lastDays(1).to}
            onChange={(day) => pick(dates().from, day)}
          />
        </Show>
      </div>
      {/* Each range on its own: switching shows the placeholder instead of the old range's numbers. */}
      <Show when={range()} keyed>
        {(_range) => (
          <QueryBoundary
            fallback={<div class="h-80 animate-pulse rounded-[14px] bg-white/7" aria-hidden="true" />}
            error={t("admin.overview.loadFailed")}
          >
            <Numbers {...dates()} />
          </QueryBoundary>
        )}
      </Show>
    </main>
  );
}

function DateInput(props: { label: string; value: string; min: string; max: string; onChange: (day: string) => void }) {
  return (
    <label class="flex items-center gap-2 text-sm text-white/60">
      {props.label}
      <input
        type="date"
        class="h-10 rounded-[10px] bg-white/7 px-3 text-white scheme-dark focus-visible:outline-2 focus-visible:outline-white"
        value={props.value}
        min={props.min}
        max={props.max}
        onChange={(event) => {
          // Typing passes through other dates, like the year 0202. They wait until they fit.
          const { value, validity } = event.currentTarget;
          if (value && validity.valid) props.onChange(value);
        }}
      />
    </label>
  );
}

function Numbers(props: { from: string; to: string }) {
  const overviewQuery = useQuery(() =>
    client.admin.overview.queryOptions({ input: { from: props.from, to: props.to } }),
  );
  const overview = () => overviewQuery.data;

  return (
    <div class="flex flex-col gap-3">
      <Attention errors={overview().errors} reliability={overview().reliability} />
      {/* On a phone, what needs work comes before how many play. */}
      <div class="flex flex-col gap-3 max-lg:flex-col-reverse">
        <Trends overview={overview()} from={props.from} to={props.to} />
        <div class="grid items-start gap-3 lg:grid-cols-[2fr_1fr]">
          <ReliabilityTable rows={overview().reliability} />
          <Versions versions={overview().versions} />
        </div>
      </div>
      <Usage usage={overview().usage} />
    </div>
  );
}
