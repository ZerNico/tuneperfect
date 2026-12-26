import type { JSX } from "@solidjs/web";
import { useQuery } from "@tanstack/solid-query";
import { getRouteApi, Link } from "@tanstack/solid-router";
import { createMemo, For, Show } from "solid-js";
import IconWarning from "~icons/ph/warning-bold";

import PageHeader from "~/components/page-header";
import QueryBoundary from "~/components/query-boundary";
import { cn } from "~/lib/cn";
import { locale, t } from "~/lib/i18n";
import { client } from "~/lib/orpc";
import { attention, MIN_TRIES, rate, type Reliability, sortReliability } from "~/lib/reliability";

const route = getRouteApi("/_auth/admin/");

const RANGES = [7, 28, 84, 364] as const;
type Overview = Awaited<ReturnType<typeof client.admin.overview.call>>;

const number = (value: number) => value.toLocaleString(locale());
const percent = (value: number) =>
  // Close to all or nothing, a whole percent is too coarse.
  value.toLocaleString(locale(), { style: "percent", maximumFractionDigits: value > 0.99 || value < 0.1 ? 1 : 0 });
/** The day is a UTC date without a time. */
const date = (day: string) => new Date(day).toLocaleDateString(locale(), { dateStyle: "medium", timeZone: "UTC" });

export default function OverviewScreen() {
  const search = route.useSearch();

  return (
    <main class="mx-auto flex w-full max-w-6xl grow flex-col px-6 pt-4 pb-8">
      <PageHeader title={t("admin.overview.title")} />
      <nav class="mb-4 flex w-fit rounded-[12px] bg-white/7 p-1">
        <For each={RANGES}>
          {(days) => (
            <Link
              from="/admin/"
              to="/admin"
              search={{ days }}
              aria-current={(search().days ?? 28) === days ? "page" : undefined}
              class={cn(
                "rounded-[9px] px-3 py-2 font-bold whitespace-nowrap text-white/60 transition-colors hover:text-white sm:px-4",
                (search().days ?? 28) === days && "bg-white/15 text-white",
              )}
            >
              {t(`admin.overview.days.${days}`)}
            </Link>
          )}
        </For>
      </nav>
      {/* Each range is its own list: switching shows the placeholder instead of numbers of the old one. */}
      <Show when={search().days ?? 28} keyed>
        {(days) => (
          <QueryBoundary
            fallback={<div class="h-80 animate-pulse rounded-[14px] bg-white/7" aria-hidden="true" />}
            error={t("admin.overview.loadFailed")}
          >
            <Numbers days={days} />
          </QueryBoundary>
        )}
      </Show>
    </main>
  );
}

function Numbers(props: { days: (typeof RANGES)[number] }) {
  const overviewQuery = useQuery(() => client.admin.overview.queryOptions({ input: { days: props.days } }));
  const data = () => overviewQuery.data;

  return (
    <div class="flex flex-col gap-3">
      <p class="text-sm text-white/60">{t("admin.overview.range", { from: date(data().from), to: date(data().to) })}</p>
      <Attention overview={data()} />
      <div class="grid items-start gap-3 lg:grid-cols-[2fr_1fr]">
        <ReliabilityTable rows={data().reliability} />
        <Versions versions={data().versions} />
      </div>
    </div>
  );
}

const CARD = "rounded-[14px] bg-white/7 p-4";
const CELL = "border-t border-white/10 py-2.5 pl-3 text-right tabular-nums";
const HEAD = "pb-2 pl-3 text-right text-sm font-normal text-white/55";

/** What to look at first, if there is anything. */
function Attention(props: { overview: Overview }) {
  const unreliable = createMemo(() => attention(props.overview.reliability));
  const errors = () => props.overview.errors;

  return (
    <Show when={errors().new + errors().returned + unreliable().length > 0}>
      <ul class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Show when={errors().returned > 0}>
          <Hint title={t("admin.overview.returnedErrors", { count: errors().returned })} errors />
        </Show>
        <Show when={errors().new > 0}>
          <Hint title={t("admin.overview.newErrors", { count: errors().new })} errors />
        </Show>
        <For each={unreliable()} keyed={(row) => row.event}>
          {(row) => (
            <Hint title={eventName(row().event)}>
              {t("admin.overview.failedOf", {
                failed: number(row().failed),
                tries: number(row().failed + row().worked),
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

function ReliabilityTable(props: { rows: Reliability[] }) {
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
                  <td class={cn(CELL, "text-white/70")}>{number(row().failed)}</td>
                  <td class={cn(CELL, "text-white/70 max-sm:hidden")}>{number(row().failed + row().worked)}</td>
                  <td class={cn(CELL, "text-white/70 max-sm:hidden")}>{before() === null ? "" : percent(before()!)}</td>
                  <td class={cn(CELL, "font-bold", now() !== null && now()! < 0.9 && "text-yellow-400")}>
                    <Show when={now() !== null} fallback={<TooFew />}>
                      {percent(now()!)}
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

function Versions(props: { versions: Overview["versions"] }) {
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
                <td class={CELL}>{number(version().starts)}</td>
                <td class={CELL}>
                  {number(version().withError)}
                  <span class="ml-2 text-white/60">
                    <Show when={version().starts >= MIN_TRIES} fallback={<TooFew />}>
                      {percent(version().withError / version().starts)}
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

const TooFew = () => <span class="text-sm font-normal text-white/45">{t("admin.overview.tooFew")}</span>;

/** A newer API may count something this page has no name for yet. */
function eventName(event: string) {
  const key = `admin.overview.events.${event.replace(".", "_")}`;
  return t(key as "admin.overview.events.songs_local") || event;
}
