import type { JSX } from "@solidjs/web";
import { createElementVirtualizer } from "@tuneperfect/solid/virtual";
import { type Accessor, createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import IconCloud from "~icons/ph/cloud-fill";
import IconMusic from "~icons/ph/music-notes-fill";

import { cn } from "~/lib/cn";
import { effectsEnabled } from "~/lib/fx";
import { t } from "~/lib/i18n";
import type { LibraryEntry, SongRef } from "~/lib/library/types";
import { libraryStore } from "~/stores/library";

/** Covers shown before load at once. Others wait a moment, so scrolling past doesn't request every one. */
const shown = new Set<string>();

export function Cover(props: { song: SongRef; entry?: LibraryEntry }) {
  const hue = () =>
    (props.song.artist + props.song.title).split("").reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 360, 0);
  const url = createMemo(() => libraryStore.coverUrl(props.entry));
  // Starts over whenever the row shows another song.
  const [ready, setReady] = createSignal(() => !url() || shown.has(url()!));
  createEffect(
    () => !ready() && url(),
    (waiting) => {
      if (!waiting) return;
      const timer = setTimeout(() => setReady(true), 150);
      return () => clearTimeout(timer);
    },
  );
  return (
    <span
      class="relative flex aspect-square h-full items-center justify-center overflow-hidden"
      style={{ background: `linear-gradient(135deg, hsl(${hue()} 65% 52%), hsl(${hue() + 48} 65% 28%))` }}
    >
      <Show when={props.song.source === "usdb"} fallback={<IconMusic class="size-1/2 opacity-70" />}>
        <IconCloud class="size-1/2 opacity-70" />
      </Show>
      <Show when={ready() && url()} keyed>
        {(src) => (
          <img
            src={src}
            alt=""
            draggable="false"
            decoding="async"
            class="absolute inset-0 size-full object-cover"
            onLoad={() => shown.add(src)}
            onError={(e) => {
              e.currentTarget.hidden = true;
            }}
          />
        )}
      </Show>
    </span>
  );
}

export function songInfo(song: SongRef, entry?: LibraryEntry) {
  const source = song.source === "usdb" ? `USDB #${song.songId}` : t("playlists.local");
  return [
    entry?.artist ?? song.artist,
    source,
    entry?.online?.creator,
    entry && (entry.voiceCount ?? 0) > 1 && t("sing.badge.duet"),
  ]
    .filter(Boolean)
    .join(" · ");
}

export function SongLabel(props: { song: SongRef; entry?: LibraryEntry }) {
  return (
    <>
      <span class="aspect-square h-11/12 max-h-14 shrink-0 overflow-hidden rounded-lg">
        <Cover song={props.song} entry={props.entry} />
      </span>
      <span class="min-w-0 grow text-left leading-tight">
        <span class="block truncate text-xl font-black">{props.entry?.title ?? props.song.title}</span>
        <span class="block truncate text-base font-bold text-white/75">{songInfo(props.song, props.entry)}</span>
      </span>
    </>
  );
}

/** Fixed-height virtual rows keep both a whole catalogue and a long playlist cheap. */
export function Rows<T>(props: {
  items: T[];
  selected: number;
  hover: (index: number) => void;
  /** Keeps each row mounted by its item, not its screen position, so the highlight stays on the item when the order changes. */
  itemKey?: (item: T) => string | number;
  /** Rows slide to their new places while the order changes. */
  animate?: boolean;
  /** Keep a section heading in the same scroll range as its first item, without a focus stop. */
  section?: { index: number; label: string };
  children: (item: Accessor<NonNullable<T>>, index: Accessor<number>) => JSX.Element;
}) {
  let container!: HTMLDivElement;
  const [height, setHeight] = createSignal(80);
  onSettled(() => {
    const measure = () => {
      if (container.clientWidth > 0) setHeight(Math.round(container.clientWidth / 12));
    };
    measure();
    // Row height changes the height of a content-sized queue. Don't resize the
    // observed list again in the same ResizeObserver delivery.
    let frame: number | undefined;
    const observer = new ResizeObserver(() => {
      if (frame !== undefined) return;
      frame = requestAnimationFrame(() => {
        frame = undefined;
        measure();
      });
    });
    observer.observe(container);
    return () => {
      observer.disconnect();
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  });
  const count = createMemo(() => props.items.length);
  const virtual = createElementVirtualizer(() => {
    const rowHeight = height();
    const section = props.section?.index;
    return {
      count: count(),
      getScrollElement: () => container,
      estimateSize: (index) => (index === section ? rowHeight * 1.5 : rowHeight),
      overscan: 3,
    };
  });
  const visible = createMemo(() => {
    const key = props.itemKey;
    return virtual.items().map((row) => {
      const item = key && props.items[row.index];
      return { ...row, identity: key && item != null ? key(item) : row.index };
    });
  });
  let pointer: number | undefined;
  createEffect(
    () => ({ selected: props.selected, height: height(), items: props.items }),
    ({ selected, items }, previous) => {
      if (selected < 0 && items !== previous?.items) container.scrollTop = 0;
      if (pointer !== selected && selected >= 0 && selected < items.length)
        virtual.scrollToIndex(selected, { align: "auto" });
      pointer = undefined;
    },
  );
  return (
    <div ref={container} data-playlist-scroll class="styled-scrollbars min-h-0 grow overflow-y-auto">
      {/* Clips vertically: rows still sliding into place after a removal would otherwise stick out below the
          shrunk list for a moment and flash a scrollbar. Sideways stays open for the moving row's scale. */}
      <div class="relative overflow-y-clip" style={{ height: `${virtual.totalSize()}px` }}>
        <For each={visible()} keyed={(row) => row.identity}>
          {(row) => {
            const index = () => row().index;
            return (
              <div
                data-playlist-row
                class={cn("absolute inset-x-0 top-0 flex flex-col py-1 pr-3", {
                  "transition-transform duration-150 ease-out": !!props.animate && effectsEnabled(),
                  "z-10": !!props.animate && index() === props.selected,
                })}
                style={{ transform: `translateY(${row().start}px)`, height: `${row().size}px` }}
                onPointerMove={(event) => {
                  if ((event.movementX || event.movementY) && props.selected !== index()) {
                    pointer = index();
                    props.hover(index());
                  }
                }}
              >
                <Show when={props.section?.index === index()}>
                  <h3
                    class="flex shrink-0 items-center text-xl font-bold text-white/75"
                    style={{ height: `${height() / 2}px` }}
                  >
                    {props.section?.label}
                  </h3>
                </Show>
                <div
                  class={cn(
                    "flex min-h-0 grow items-center gap-3 rounded-xl px-4 transition-colors",
                    props.selected === index() ? "gradient-sing bg-linear-to-r" : "bg-black/20",
                  )}
                >
                  <Show when={props.items[index()]}>{(item) => props.children(item, index)}</Show>
                </div>
              </div>
            );
          }}
        </For>
      </div>
    </div>
  );
}
