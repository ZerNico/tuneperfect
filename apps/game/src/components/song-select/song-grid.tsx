import type { JSX } from "@solidjs/web";
import { createElementVirtualizer } from "@tuneperfect/solid/virtual";
import { type Accessor, createEffect, createMemo, createSignal, For, onCleanup, onSettled, untrack } from "solid-js";

import { useNavigation } from "~/hooks/navigation";
import { type ClassValue, cn } from "~/lib/cn";

import { pageIndex } from "./selection";

const GAP = 12;
const PADDING = 16;

type ScrollMode = "smooth" | "instant" | "none";

interface GridLayout {
  columns: number;
  /** Height of a row (with the gap below it) in a container this wide. */
  rowHeight: (width: number) => number;
  /** Space above the first and below the last row. */
  verticalPadding: (rowHeight: number) => number;
  /** How close to the edge the selected row gets before the grid scrolls. */
  scrollPadding: (rowHeight: number) => number;
  /** Shortest time between two moves while a direction is held, and how they scroll. */
  repeatMs: number;
  repeatScroll: ScrollMode;
  class: string;
}

const LAYOUTS = {
  covers: {
    columns: 5,
    rowHeight: (width) => (width - PADDING * 2 - GAP * 4) / 5 + GAP,
    verticalPadding: () => 20,
    scrollPadding: () => 20,
    repeatMs: 100,
    repeatScroll: "smooth",
    class: "grid-cols-5 gap-3 px-4",
  },
  // Up and down already reach every song here, so left and right turn pages. The next song stays visible.
  list: {
    columns: 1,
    rowHeight: (width) => width * 0.082,
    verticalPadding: (rowHeight) => rowHeight * 0.15,
    scrollPadding: (rowHeight) => rowHeight,
    repeatMs: 0,
    // At this pace smooth scrolling falls behind and the selected song leaves the screen.
    repeatScroll: "instant",
    class: "grid-cols-1 px-2.5",
  },
} satisfies Record<string, GridLayout>;
const HOVER_DELAY_MS = 140;
/** Held page turns stay slow enough to see where the list is. */
const PAGE_REPEAT_MS = 200;

interface SongGridProps<T> {
  /** Five covers per row, or one song per row. Fixed for the grid's lifetime. */
  layout: keyof typeof LAYOUTS;
  /** Already filtered and sorted. */
  items: T[];
  /** The selected item's index; the grid scrolls to keep it in view. */
  selectedIndex: number;
  /** Called once per card; `selected` is reactive so the card only updates its highlight. */
  renderCard: (item: T, selected: Accessor<boolean>) => JSX.Element;
  /** A move to another item (keys or pointer); the selection follows through `selectedIndex`. */
  onSelect: (index: number) => void;
  onConfirm?: (item: T) => void;
  class?: ClassValue;
}

/** Virtualised cover grid or song list with keyboard/gamepad navigation. */
export function SongGrid<T>(props: SongGridProps<T>) {
  const layout: GridLayout = untrack(() => LAYOUTS[props.layout]);
  const { columns } = layout;
  let containerRef!: HTMLDivElement;

  // 0 until measured: nothing is scrolled to before the rows have their real height.
  const [rowHeight, setRowHeight] = createSignal(0);

  const verticalPadding = () => layout.verticalPadding(rowHeight());

  // A new height is a new set of options, which makes the virtualizer measure again.
  const virtualizer = createElementVirtualizer(() => {
    // oxlint-disable-next-line solid/reactivity
    const height = rowHeight() || 120;
    return {
      count: Math.ceil(props.items.length / columns),
      getScrollElement: () => containerRef,
      estimateSize: () => height,
      overscan: 3,
    };
  });

  onSettled(() => {
    const measureRowHeight = () => {
      setRowHeight(layout.rowHeight(containerRef.clientWidth));
    };
    measureRowHeight();
    const resizeObserver = new ResizeObserver(measureRowHeight);
    resizeObserver.observe(containerRef);
    return () => resizeObserver.disconnect();
  });

  /** Scrolls the row of `index` into view (by as little as needed), or centres it. */
  const scrollToIndex = (index: number, height: number, mode: "smooth" | "instant" | "center") => {
    const rowStart = Math.floor(index / columns) * height + layout.verticalPadding(height);
    const padding = layout.scrollPadding(height);
    const rowEnd = rowStart + height;
    const viewportTop = containerRef.scrollTop;
    const viewportBottom = viewportTop + containerRef.clientHeight;

    let top: number | null = null;
    if (mode === "center") top = rowStart + height / 2 - containerRef.clientHeight / 2;
    else if (rowStart < viewportTop + padding) top = rowStart - padding;
    else if (rowEnd > viewportBottom - padding) top = rowEnd - containerRef.clientHeight + padding;

    if (top !== null) containerRef.scrollTo({ top: Math.max(0, top), behavior: mode === "smooth" ? "smooth" : "auto" });
  };

  // How the next change of the selection scrolls, when this grid made it: keys scroll smoothly, the pointer not
  // at all (its card is on screen). Changes from outside (a new list, random) jump.
  let pending: { index: number; mode: ScrollMode } | undefined;
  let placed = false;

  createEffect(
    () => ({ index: props.selectedIndex, items: props.items, height: rowHeight() }),
    ({ index, height }) => {
      if (height === 0 || index < 0) return;
      const mode = pending?.index === index ? pending.mode : "instant";
      pending = undefined;
      // The first time (entering the browser), the selection is centred, once the rows have their measured height.
      if (!placed) {
        placed = true;
        const frame = requestAnimationFrame(() => scrollToIndex(index, height, "center"));
        return () => cancelAnimationFrame(frame);
      }
      if (mode !== "none") {
        scrollToIndex(index, height, mode);
      }
    },
  );

  const select = (index: number, mode: ScrollMode) => {
    pending = { index, mode };
    props.onSelect(index);
  };

  const turnsPage = (direction: "up" | "down" | "left" | "right") =>
    columns === 1 && (direction === "left" || direction === "right");

  const navigate = (direction: "up" | "down" | "left" | "right", scroll: ScrollMode) => {
    if (turnsPage(direction)) return page(direction === "left" ? -1 : 1);
    // Keys win over a hover that hasn't settled yet.
    cancelHover();
    const count = props.items.length;
    if (count === 0) return;

    const current = props.selectedIndex;
    let next = current;
    switch (direction) {
      case "left":
        if (current % columns > 0) next = current - 1;
        break;
      case "right":
        if (current % columns < columns - 1 && current + 1 < count) next = current + 1;
        break;
      case "up":
        if (current >= columns) next = current - columns;
        break;
      case "down":
        if (current + columns < count) next = current + columns;
        break;
    }

    if (next !== current) select(next, scroll);
  };

  // Rate-limit real repeats only. A trailing timer could move the selection after
  // the stick is released or after another navigation layer has taken over.
  let lastRepeat = 0;
  const arrow = (direction: "left" | "right" | "up" | "down") => ({
    down: () => navigate(direction, "smooth"),
    repeat: () => {
      const now = performance.now();
      if (now - lastRepeat < (turnsPage(direction) ? PAGE_REPEAT_MS : layout.repeatMs)) return;
      lastRepeat = now;
      navigate(direction, layout.repeatScroll);
    },
  });

  const page = (direction: -1 | 1) => {
    cancelHover();
    const height = rowHeight();
    if (!height) return;
    const rows = Math.max(1, Math.floor((containerRef.clientHeight - 2 * layout.scrollPadding(height)) / height));
    const index = pageIndex(props.selectedIndex, props.items.length, rows * columns, direction);
    if (index >= 0 && index !== props.selectedIndex) select(index, "instant");
  };

  useNavigation({
    actions: {
      left: arrow("left"),
      right: arrow("right"),
      up: arrow("up"),
      down: arrow("down"),
      "page-up": () => page(-1),
      "page-down": () => page(1),
    },
  });

  // Real pointer movement only: smooth scrolling moves cards under a resting pointer,
  // which must not steal the keyboard's selection (browsers fake hover events for that).
  // The pointer has to rest on a card briefly. Crossing covers on the way to the bottom bar
  // must not change which song its buttons act on.
  let hover: { index: number; timer: ReturnType<typeof setTimeout> } | undefined;
  const cancelHover = () => {
    if (hover) clearTimeout(hover.timer);
    hover = undefined;
  };
  onCleanup(cancelHover);
  const handlePointerMove = (event: PointerEvent, index: number) => {
    if (event.movementX === 0 && event.movementY === 0) return;
    if (index === props.selectedIndex) return cancelHover();
    if (hover?.index === index) return;
    cancelHover();
    const song = props.items[index];
    hover = {
      index,
      timer: setTimeout(() => {
        hover = undefined;
        // The results may have changed meanwhile: the song the pointer rested on, wherever it is now.
        const now = props.items.indexOf(song!);
        if (now >= 0) select(now, "none");
      }, HOVER_DELAY_MS),
    };
  };
  const handleClick = (song: T, index: number) => {
    // Scrolling can put a different card under a stationary pointer. An explicit
    // click selects that card even when no pointermove preceded it.
    cancelHover();
    if (index !== props.selectedIndex) select(index, "none");
    props.onConfirm?.(song);
  };

  return (
    <div ref={containerRef} class={cn("styled-scrollbars overflow-y-auto", props.class)}>
      <div class="relative w-full" style={{ height: `${virtualizer.totalSize() + verticalPadding() * 2}px` }}>
        {/* Keyed by row index: scrolling hands out new row objects, which would otherwise
            rebuild every visible cover (and reload its image). */}
        <For each={virtualizer.items()} keyed={(row) => row.index}>
          {(virtualRow) => {
            const baseIndex = () => virtualRow().index * columns;
            // Only the rows on screen are sliced out of the list.
            const rowItems = createMemo(() => props.items.slice(baseIndex(), baseIndex() + columns));

            return (
              <div
                class={cn("absolute top-0 left-0 grid w-full", layout.class)}
                style={{ transform: `translateY(${virtualRow().start + verticalPadding()}px)` }}
              >
                {/* By identity: an edited song is a new object and gets a new card. */}
                <For each={rowItems()}>
                  {(song, colIndex) => {
                    const itemIndex = () => baseIndex() + colIndex();
                    const selected = createMemo(() => props.selectedIndex === itemIndex());
                    return (
                      <div
                        onPointerMove={(event) => handlePointerMove(event, itemIndex())}
                        onPointerLeave={cancelHover}
                        onClick={() => handleClick(song, itemIndex())}
                        onKeyDown={(e) => e.key === "Enter" && handleClick(song, itemIndex())}
                      >
                        {/* Created once per card; the selection accessor is read reactively inside it. */}
                        {untrack(() => props.renderCard(song, selected))}
                      </div>
                    );
                  }}
                </For>
              </div>
            );
          }}
        </For>
      </div>
    </div>
  );
}
