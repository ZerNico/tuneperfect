import { createEffect, createSignal, For, onSettled, Show } from "solid-js";
import IconMagnifyingGlass from "~icons/ph/magnifying-glass-bold";
import IconSliders from "~icons/ph/sliders-horizontal-bold";
import IconSort from "~icons/ph/sort-ascending-bold";
import IconX from "~icons/ph/x-bold";

import { Chip, type FilterField, FilterSheet, OptionSheet } from "~/components/remote/extras";
import RowButton, { CountBadge } from "~/components/ui/row-button";
import { t } from "~/lib/i18n";
import { HEADER_HEIGHT, setStuckBarHeight } from "~/lib/top-bar";

/**
 * The search bar of the Songs page, stuck under the header while scrolling, with the sort and filters next to it (each
 * picked in a sheet) and the active filters below, each removed with a tap.
 */
export default function SongsToolbar<FilterId extends string>(props: {
  searchQuery: string;
  onSearch: (query: string) => void;
  sortable: boolean;
  sortOptions: { value: string; label: string }[];
  sort: string | undefined;
  onSort: (value: string) => void;
  /** The filters on offer, with the values picked. */
  filters: FilterField<FilterId>[];
  onFilter: (id: FilterId, value: string | null) => void;
  /** The bar hides with the song list while Up next shows. */
  hidden: boolean;
}) {
  const [sortSheet, setSortSheet] = createSignal(false);
  const [filterSheet, setFilterSheet] = createSignal(false);
  const active = () => props.filters.filter((field) => field.value !== null);
  const sortLabel = () => props.sortOptions.find((option) => option.value === props.sort)?.label ?? "";

  // While the search bar is stuck under the header, the header's backdrop grows to cover it (one layer,
  // no seam). A marker just above the bar leaves the area under the header exactly when the bar sticks.
  const [marker, setMarker] = createSignal<HTMLDivElement>();
  const [bar, setBar] = createSignal<HTMLDivElement>();
  const [stuck, setStuck] = createSignal(false);
  const [barHeight, setBarHeight] = createSignal(0);
  onSettled(() => {
    const markerElement = marker();
    const barElement = bar();
    if (!markerElement || !barElement) return;

    const intersection = new IntersectionObserver(([entry]) => setStuck(!!entry && !entry.isIntersecting), {
      rootMargin: `-${HEADER_HEIGHT}px 0px 0px 0px`,
    });
    intersection.observe(markerElement);
    const resize = new ResizeObserver(() => setBarHeight(barElement.offsetHeight));
    resize.observe(barElement);

    return () => {
      intersection.disconnect();
      resize.disconnect();
      setStuckBarHeight(0);
    };
  });
  // A block, not the setter itself: an effect's second function may only return a cleanup.
  createEffect(
    () => (stuck() && !props.hidden ? barHeight() : 0),
    (height) => {
      setStuckBarHeight(height);
    },
  );

  return (
    <>
      <div ref={setMarker} aria-hidden="true" />
      <div ref={setBar} class="sticky top-16 z-6 flex gap-2 pt-1 pb-3">
        <label class="flex h-11 min-w-0 grow items-center gap-2 rounded-[12px] bg-white/8 px-3 focus-within:ring-2 focus-within:ring-white/40">
          <IconMagnifyingGlass class="shrink-0 text-white/45" />
          <input
            type="search"
            value={props.searchQuery}
            onInput={(event) => props.onSearch(event.currentTarget.value)}
            placeholder={t("songs.searchPlaceholder")}
            aria-label={t("songs.searchPlaceholder")}
            enterkeyhint="search"
            class="h-full min-w-0 grow bg-transparent text-white placeholder:text-white/45 focus:outline-none [&::-webkit-search-cancel-button]:hidden"
          />
          <Show when={props.searchQuery}>
            <button
              type="button"
              aria-label={t("songs.clearSearch")}
              class="-mr-1 flex size-8 cursor-pointer items-center justify-center rounded-[8px] text-white/60 hover:text-white"
              onClick={() => props.onSearch("")}
            >
              <IconX />
            </button>
          </Show>
        </label>
        <Show when={props.sortable}>
          <RowButton
            sheet
            class="gap-1.5"
            label={`${t("songs.sortBy")}: ${sortLabel()}`}
            onClick={() => setSortSheet(true)}
          >
            <IconSort class="text-lg" />
            {sortLabel()}
          </RowButton>
        </Show>
        <Show when={props.filters.length > 0}>
          <RowButton
            sheet
            class="gap-1.5"
            label={active().length ? `${t("songs.filters")}: ${active().length}` : t("songs.filters")}
            onClick={() => setFilterSheet(true)}
          >
            <IconSliders class="text-lg" />
            <Show when={active().length > 0}>
              <CountBadge count={active().length} />
            </Show>
          </RowButton>
        </Show>
      </div>
      <Show when={active().length > 0}>
        <div class="mb-3 flex flex-wrap gap-2">
          <For each={active()} keyed={(field) => field.id}>
            {(field) => {
              const label = () =>
                field().options.find((option) => option.value === field().value)?.label ?? field().value ?? "";
              return (
                <Chip
                  active
                  label={label()}
                  action={t("songs.removeFilter", { label: label() })}
                  trailing={<IconX class="shrink-0 text-sm opacity-70" />}
                  onClick={() => props.onFilter(field().id, null)}
                />
              );
            }}
          </For>
        </div>
      </Show>

      <Show when={sortSheet()}>
        <OptionSheet
          title={t("songs.sortBy")}
          options={props.sortOptions}
          value={props.sort}
          onPick={props.onSort}
          onClose={() => setSortSheet(false)}
        />
      </Show>
      <Show when={filterSheet()}>
        <FilterSheet filters={props.filters} onFilter={props.onFilter} onClose={() => setFilterSheet(false)} />
      </Show>
    </>
  );
}
