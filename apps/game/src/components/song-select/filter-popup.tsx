import { createMemo, For, Show } from "solid-js";
import IconTriangleLeft from "~icons/ph/caret-left-fill";
import IconTriangleRight from "~icons/ph/caret-right-fill";
import IconList from "~icons/ph/list-bullets-bold";
import IconTrash from "~icons/ph/trash-bold";
import IconF6 from "~icons/sing/f6-key";
import IconF7 from "~icons/sing/f7-key";

import { createClickOutside } from "~/hooks/click-outside";
import { createListNavigation } from "~/hooks/list-navigation";
import { keyMode, type NavigationActions } from "~/hooks/navigation";
import {
  DEFAULT_FILTERS,
  type SongFilters,
  type SongLike,
  type SongTypeFilter,
  type SortOption,
} from "~/hooks/use-song-filter";
import { cn } from "~/lib/cn";
import { t } from "~/lib/i18n";
import { playSound } from "~/lib/sound";
import { formatDecade, getFacets, typeLabel } from "~/lib/utils/song-facets";

import Plate from "../ui/plate";
import { SongShortcut } from "./song-shortcut";

interface FilterPopupProps {
  songs: SongLike[];
  filters: SongFilters;
  onChange: (filters: SongFilters) => void;
  onClose: () => void;
  onLibrary: () => void;
  /** The current song source. ←/→ steps through them, A shows the whole list. */
  library: { label: string; onStep: (direction: -1 | 1) => void };
  onQueue: () => void;
  sort: SortOption;
  onSort: (direction: -1 | 1) => void;
}

type FilterId = keyof SongFilters;
type RowKind = "library" | "sort" | FilterId | "clear";

interface RowDescriptor {
  kind: RowKind;
  label: string;
  // For "clear" rows there is no value display.
  valueLabel?: string;
  // Whether the row currently has any non-default value (for visual highlight).
  active?: boolean;
  // Cycle handlers (omitted for "clear").
  onLeft?: () => void;
  onRight?: () => void;
  // Confirm handler (used by "clear" + treated as right cycle elsewhere).
  onConfirm?: () => void;
}

/** A filter's value as a string (what phones get too): null while it's off. */
export const filterValue = (filters: SongFilters, id: FilterId): string | null => {
  const value = filters[id];
  if (id === "type") return value === "all" ? null : String(value);
  return value === null ? null : String(value);
};

/** `filters` with filter `id` set to `value`, from `filterValue`'s form. */
export const withFilterValue = (filters: SongFilters, id: FilterId, value: string | null): SongFilters => {
  if (id === "type") return { ...filters, type: (value ?? "all") as SongTypeFilter };
  if (id === "decade") return { ...filters, decade: value === null ? null : Number(value) };
  return { ...filters, [id]: value };
};

const valueLabel = (id: FilterId, value: string) =>
  id === "type" ? typeLabel(value as SongTypeFilter) : id === "decade" ? formatDecade(Number(value)) : value;

/**
 * The filters `songs` offer, with their values (not "off"). Type always; the others only when some
 * song has a value for them.
 */
export const filterFields = (songs: SongLike[]) => {
  const facets = getFacets(songs);
  const fields: { id: FilterId; label: string; values: string[] }[] = [
    { id: "type", label: t("sing.filter.type"), values: ["solo", "duet"] },
    { id: "decade", label: t("sing.filter.decade"), values: facets.decades.map(String) },
    { id: "genre", label: t("sing.filter.genre"), values: facets.genres },
    { id: "language", label: t("sing.filter.language"), values: facets.languages },
    { id: "edition", label: t("sing.filter.edition"), values: facets.editions },
  ];
  return fields
    .filter((field) => field.values.length > 0)
    .map(({ id, label, values }) => ({
      id,
      label,
      options: values.map((value) => ({ value, label: valueLabel(id, value) })),
    }));
};

const cycle = <T,>(values: ReadonlyArray<T | null>, current: T | null, direction: "left" | "right"): T | null => {
  if (values.length === 0) return null;
  const index = values.findIndex((v) => v === current);
  const safeIndex = index === -1 ? 0 : index;
  const length = values.length;
  const nextIndex = direction === "right" ? (safeIndex + 1) % length : (safeIndex - 1 + length) % length;
  return values[nextIndex] ?? null;
};

export function FilterPopup(props: FilterPopupProps) {
  let popupRef!: HTMLDivElement;

  const fields = createMemo(() => filterFields(props.songs));

  const anyActive = () => rows().some((row) => row.active);
  const rows = createMemo<RowDescriptor[]>(() => {
    const list: RowDescriptor[] = [
      {
        kind: "library",
        label: t("library.title"),
        valueLabel: props.library.label,
        onLeft: () => props.library.onStep(-1),
        onRight: () => props.library.onStep(1),
        onConfirm: props.onLibrary,
      },
      {
        kind: "sort",
        label: t("sing.filter.sortBy"),
        valueLabel: t(`sing.sort.${props.sort}`),
        onLeft: () => props.onSort(-1),
        onRight: () => props.onSort(1),
      },
    ];

    for (const field of fields()) {
      const value = filterValue(props.filters, field.id);
      const step = (direction: "left" | "right") => () => {
        const values = [null, ...field.options.map((option) => option.value)];
        const next = cycle(values, filterValue(props.filters, field.id), direction);
        props.onChange(withFilterValue(props.filters, field.id, next));
      };
      list.push({
        kind: field.id,
        label: field.label,
        valueLabel: value === null ? t("sing.filter.any") : valueLabel(field.id, value),
        active: value !== null,
        onLeft: step("left"),
        onRight: step("right"),
      });
    }

    list.push({
      kind: "clear",
      label: t("sing.filter.clearAll"),
      onConfirm: () => props.onChange({ ...DEFAULT_FILTERS }),
    });

    return list;
  });

  createClickOutside(
    () => popupRef,
    () => props.onClose(),
  );

  const list = createListNavigation({
    get count() {
      return rows().length;
    },
    layer: 1,
    // What left, right and confirm do depends on the row.
    actions: (position): NavigationActions => {
      // Runs inside the navigation's memo, which calls it again whenever the rows change.
      // oxlint-disable-next-line solid/reactivity
      const row = rows()[position];
      const left = row?.onLeft;
      const right = row?.onRight;
      const step = (change: () => void) => () => {
        change();
        playSound("select");
      };
      const confirm =
        row?.kind === "clear" || row?.kind === "library"
          ? () => {
              row.onConfirm?.();
              playSound("confirm");
            }
          : right && step(right);
      return {
        back: props.onClose,
        library: props.onLibrary,
        "open-queue": props.onQueue,
        "sort-left": step(() => props.onSort(-1)),
        "sort-right": step(() => props.onSort(1)),
        filter: props.onClose,
        "song-filter": props.onClose,
        left: left ? step(left) : null,
        right: right ? step(right) : null,
        confirm: confirm || null,
      };
    },
  });

  return (
    <div class="absolute top-full left-1/2 z-20 mt-2 -translate-x-1/2" ref={popupRef}>
      {/* Slides in once opened; closing removes it at once (it's unmounted with its navigation). */}
      <div class="w-[31cqw] rounded-2xl glass p-3 text-white transition-[opacity,translate] duration-200 ease-out starting:-translate-y-2.5 starting:opacity-0">
        <div class="flex flex-col gap-1">
          {/* Keyed by kind: a changed value updates its row instead of rebuilding it. */}
          <For each={rows()} keyed={(row) => row.kind}>
            {(row, index) => {
              const selected = () => list.isSelected(index());
              return (
                <Show
                  when={row().kind !== "clear"}
                  fallback={
                    <Plate
                      as="button"
                      size="sm"
                      class="mt-2 w-full"
                      gradient="gradient-sing"
                      selected={selected()}
                      contentClass={cn("flex items-center justify-center gap-2 font-bold", {
                        "text-white/50": !anyActive() && !selected(),
                      })}
                      onClick={() => {
                        list.set(index());
                        row().onConfirm?.();
                        playSound("confirm");
                      }}
                      onHoverMove={() => list.set(index())}
                    >
                      <IconTrash />
                      <span>{row().label}</span>
                    </Plate>
                  }
                >
                  <Show when={row().kind === "type"}>
                    <span class="mt-2 border-t border-white/10 px-3 pt-3 pb-1 text-sm font-bold text-white/60">
                      {t("sing.filter.filters")}
                    </span>
                  </Show>
                  <div
                    class={cn("flex items-center gap-3 rounded-lg px-3 py-1.5 transition-colors ring-inset", {
                      "bg-white/20 ring-2 ring-white/70": selected(),
                    })}
                    onPointerMove={(event) => {
                      if ((event.movementX || event.movementY) && !selected()) list.set(index());
                    }}
                  >
                    <span
                      class={cn("min-w-0 flex-1 truncate text-base font-bold", {
                        "text-white": row().active || selected(),
                        "text-white/70": !row().active && !selected(),
                      })}
                    >
                      {row().label}
                    </span>
                    <Show when={row().kind === "library" && keyMode() === "keyboard"}>
                      <SongShortcut action="library" />
                    </Show>
                    <Show when={row().kind === "sort" && selected() && keyMode() === "keyboard"}>
                      <span class="flex shrink-0 gap-1 text-sm text-white/75">
                        <IconF6 />
                        <IconF7 />
                      </span>
                    </Show>
                    <div class="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        class="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md bg-white/10 transition-transform hover:opacity-75 active:scale-95"
                        onClick={() => {
                          list.set(index());
                          row().onLeft?.();
                          playSound("select");
                        }}
                      >
                        <IconTriangleLeft class="text-xs" />
                      </button>
                      {/* The value is the big click target: it cycles, or opens the list for Library. */}
                      <button
                        type="button"
                        class={cn(
                          "flex w-44 cursor-pointer items-center justify-center gap-1.5 rounded-md px-3 py-0.5 text-base",
                          row().active ? "bg-green-400/25 font-bold text-green-100" : "bg-white/10 text-white/80",
                          "hover:bg-white/20",
                        )}
                        title={row().valueLabel}
                        onClick={() => {
                          list.set(index());
                          if (row().kind === "library") row().onConfirm?.();
                          else {
                            row().onRight?.();
                            playSound("select");
                          }
                        }}
                      >
                        <span class="min-w-0 truncate">{row().valueLabel}</span>
                        <Show when={row().kind === "library"}>
                          <IconList class="shrink-0 text-sm opacity-70" />
                        </Show>
                      </button>
                      <button
                        type="button"
                        class="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md bg-white/10 transition-transform hover:opacity-75 active:scale-95"
                        onClick={() => {
                          list.set(index());
                          row().onRight?.();
                          playSound("select");
                        }}
                      >
                        <IconTriangleRight class="text-xs" />
                      </button>
                    </div>
                  </div>
                </Show>
              );
            }}
          </For>
          <Show when={props.filters.type !== "all" && props.songs.some((song) => song.voiceCount == null)}>
            <span class="mt-1 px-2 text-sm text-white/70">{t("library.unknownType")}</span>
          </Show>
        </div>
      </div>
    </div>
  );
}
