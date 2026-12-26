import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query";
import { getRouteApi, Link } from "@tanstack/solid-router";
import { createMemo, For, Show } from "solid-js";
import IconCheck from "~icons/ph/check-circle-bold";

import PageHeader from "~/components/page-header";
import QueryBoundary from "~/components/query-boundary";
import Button from "~/components/ui/button";
import EmptyState from "~/components/ui/empty-state";
import { cn } from "~/lib/cn";
import { locale, t } from "~/lib/i18n";
import { client } from "~/lib/orpc";
import { timeAgo } from "~/lib/time-ago";
import { notify } from "~/lib/toast";

const route = getRouteApi("/_auth/admin/errors");

const STATUSES = ["open", "fixed", "ignored"] as const;
type Status = (typeof STATUSES)[number];
type AdminError = Awaited<ReturnType<typeof client.admin.errors.call>>[number];

/** How long an error is marked as new. */
const NEW_MS = 7 * 24 * 60 * 60 * 1000;

const title = (error: AdminError) => (error.message ? `${error.name}: ${error.message}` : error.name);

export default function ErrorsScreen() {
  const search = route.useSearch();
  const status = () => search().status ?? "open";
  const selectedId = () => search().id;
  const errorsQuery = useQuery(() => client.admin.errors.queryOptions());
  // A link to an error that's gone or has another status shows the list, so it needs its header.
  const showsError = () =>
    !errorsQuery.isPending &&
    !errorsQuery.isLoadingError &&
    errorsQuery.data.some((error) => error.id === selectedId() && error.status === status());

  return (
    <main class="mx-auto flex w-full max-w-6xl grow flex-col px-6 pt-4 pb-8">
      <div class={cn(showsError() && "max-lg:hidden")}>
        <PageHeader title={t("admin.errors.title")} />
        <StatusTabs status={status()} />
      </div>
      <QueryBoundary fallback={<ErrorsPlaceholder />} error={t("admin.errors.loadFailed")}>
        <ErrorList
          errors={errorsQuery.data.filter((error) => error.status === status())}
          selectedId={selectedId()}
          status={status()}
        />
      </QueryBoundary>
    </main>
  );
}

function StatusTabs(props: { status: Status }) {
  return (
    <nav class="mb-4 flex w-fit rounded-[12px] bg-white/7 p-1">
      <For each={STATUSES}>
        {(status) => (
          <Link
            from="/admin/errors"
            to="/admin/errors"
            search={{ status }}
            aria-current={props.status === status ? "page" : undefined}
            class={cn(
              "rounded-[9px] px-4 py-2 font-bold text-white/60 transition-colors hover:text-white",
              props.status === status && "bg-white/15 text-white",
            )}
          >
            {t(`admin.errors.status.${status}`)}
          </Link>
        )}
      </For>
    </nav>
  );
}

/** Next to each other on a big screen. A phone shows the list or the error. */
function ErrorList(props: { errors: AdminError[]; selectedId: string | undefined; status: Status }) {
  const selected = createMemo(() => props.errors.find((error) => error.id === props.selectedId));

  return (
    <Show
      when={props.errors.length > 0}
      fallback={<EmptyState icon={<IconCheck />} title={t(`admin.errors.empty.${props.status}`)} />}
    >
      <div class="grid items-start gap-3 lg:grid-cols-[2fr_3fr]">
        <div class={cn("flex min-w-0 flex-col gap-2", selected() && "max-lg:hidden")}>
          <For each={props.errors} keyed={(error) => error.id}>
            {(error) => (
              <Link
                from="/admin/errors"
                to="/admin/errors"
                search={{ status: props.status, id: error().id }}
                class={cn(
                  "flex min-h-16 items-center gap-4 rounded-[14px] bg-white/7 px-4 py-3 transition-colors hover:bg-white/10",
                  error().id === props.selectedId && "bg-white/15 hover:bg-white/15",
                )}
              >
                <span class="min-w-10 text-right text-lg font-black tabular-nums">{error().count}×</span>
                <span class="flex min-w-0 grow flex-col">
                  <span class="truncate font-bold">{title(error())}</span>
                  <span class="truncate text-sm text-white/60">
                    {error().code} · {error().versions[0]} · {timeAgo(error().lastSeenAt, Date.now())}
                  </span>
                </span>
                <Mark error={error()} />
              </Link>
            )}
          </For>
        </div>
        <Show
          when={selected()}
          fallback={
            <div class="rounded-[14px] bg-white/7 p-10 text-center text-white/60 max-lg:hidden">
              {t("admin.errors.pick")}
            </div>
          }
        >
          {(error) => <ErrorDetails error={error()} />}
        </Show>
      </div>
    </Show>
  );
}

function Mark(props: { error: AdminError }) {
  const isNew = () => Date.now() - props.error.firstSeenAt.getTime() < NEW_MS;
  return (
    <Show when={props.error.status === "open" && (props.error.returnedAt || isNew())}>
      <span
        class={cn(
          "shrink-0 rounded-[6px] px-2 py-0.5 text-[length:12px] font-black text-white",
          props.error.returnedAt ? "bg-orange-800" : "bg-cyan-700",
        )}
      >
        {t(props.error.returnedAt ? "admin.errors.returned" : "admin.errors.new")}
      </span>
    </Show>
  );
}

function ErrorDetails(props: { error: AdminError }) {
  const navigate = route.useNavigate();
  const queryClient = useQueryClient();
  const statusMutation = useMutation(() =>
    client.admin.setErrorStatus.mutationOptions({
      onError: () => notify({ intent: "error", message: t("error.unknown") }),
      onSuccess: async () => {
        await navigate({ search: (search) => ({ status: search.status }) });
        await queryClient.invalidateQueries({ queryKey: client.admin.errors.key() });
      },
    }),
  );
  // The failure was already shown.
  const setStatus = (status: Status) => statusMutation.mutate({ id: props.error.id, status }).catch(() => {});

  const date = (value: Date) => value.toLocaleString(locale(), { dateStyle: "medium", timeStyle: "short" });
  const details = (): [string, string][] => [
    [t("admin.errors.where"), `${props.error.source}, ${props.error.code}`],
    [t("admin.errors.versions"), props.error.versions.join(", ")],
    [t("admin.errors.systems"), props.error.systems.join(", ")],
    [t("admin.errors.firstSeen"), date(props.error.firstSeenAt)],
    [t("admin.errors.lastSeen"), date(props.error.lastSeenAt)],
  ];

  const copy = async () => {
    const lines = [title(props.error), props.error.stack, "", ...details().map(([name, value]) => `${name}: ${value}`)];
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      notify({ intent: "success", message: t("admin.errors.copied") });
    } catch {
      notify({ intent: "error", message: t("error.unknown") });
    }
  };

  return (
    <article class="flex min-w-0 flex-col gap-5 lg:rounded-[14px] lg:bg-white/7 lg:p-5">
      <div class="lg:hidden">
        <PageHeader
          title={t("admin.errors.title")}
          back={{
            label: t("admin.errors.back"),
            onClick: () => void navigate({ search: (search) => ({ status: search.status }) }),
          }}
        />
      </div>
      <header>
        <h2 class="text-xl font-bold break-words">{title(props.error)}</h2>
        <p class="text-sm text-white/60">{t("admin.errors.times", { count: props.error.count })}</p>
      </header>

      <QueryBoundary
        fallback={<div class="h-24 animate-pulse rounded-[12px] bg-white/7" />}
        error={t("admin.errors.loadFailed")}
      >
        <Days id={props.error.id} />
      </QueryBoundary>

      <Show when={props.error.stack}>
        <pre class="overflow-x-auto rounded-[12px] bg-black/35 p-3 font-mono text-[length:13px] leading-relaxed text-white/85">
          {props.error.stack}
        </pre>
      </Show>

      <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[length:15px]">
        <For each={details()} keyed={([name]) => name}>
          {(detail) => (
            <>
              <dt class="text-white/55">{detail()[0]}</dt>
              <dd class="min-w-0 break-words">{detail()[1]}</dd>
            </>
          )}
        </For>
      </dl>

      <div class="flex flex-wrap gap-2">
        <Show
          when={props.error.status === "open"}
          fallback={<Button onClick={() => setStatus("open")}>{t("admin.errors.reopen")}</Button>}
        >
          <Button intent="gradient" onClick={() => setStatus("fixed")}>
            {t("admin.errors.markFixed")}
          </Button>
          <Button onClick={() => setStatus("ignored")}>{t("admin.errors.ignore")}</Button>
        </Show>
        <Button onClick={copy}>{t("admin.errors.copy")}</Button>
      </div>
    </article>
  );
}

function Days(props: { id: string }) {
  const daysQuery = useQuery(() => client.admin.errorDays.queryOptions({ input: { id: props.id } }));
  const most = createMemo(() => Math.max(1, ...daysQuery.data.map((day) => day.count)));
  // The day is a UTC date without a time.
  const label = (day: string) =>
    new Date(day).toLocaleDateString(locale(), { day: "numeric", month: "short", timeZone: "UTC" });

  return (
    <section>
      <h3 class="mb-2 text-sm text-white/60">{t("admin.errors.lastDays", { count: daysQuery.data.length })}</h3>
      <ol class="flex h-20 items-end gap-1.5">
        <For each={daysQuery.data} keyed={(day) => day.day}>
          {(day) => (
            <li
              class="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1"
              title={`${label(day().day)}: ${day().count}`}
            >
              <span class="text-[length:12px] font-bold tabular-nums">{day().count || ""}</span>
              <span
                class={cn("w-full max-w-6 rounded-[4px]", day().count ? "bg-cyan-600" : "bg-white/12")}
                style={{ height: day().count ? `${Math.max(8, (day().count / most()) * 75)}%` : "2px" }}
              />
            </li>
          )}
        </For>
      </ol>
      <div class="mt-1 flex justify-between text-[length:12px] text-white/50">
        <span>{label(daysQuery.data[0]!.day)}</span>
        <span>{label(daysQuery.data.at(-1)!.day)}</span>
      </div>
    </section>
  );
}

function ErrorsPlaceholder() {
  return (
    <div class="flex flex-col gap-2 lg:w-2/5" aria-hidden="true">
      <div class="h-16 animate-pulse rounded-[14px] bg-white/7" />
      <div class="h-16 animate-pulse rounded-[14px] bg-white/7" />
    </div>
  );
}
