import { Dynamic } from "@solidjs/web";
import { playlistIdOf } from "@tuneperfect/webrtc/contracts/game";
import { createMemo, For, onSettled, Show } from "solid-js";
import IconCheck from "~icons/ph/check-bold";
import IconClock from "~icons/ph/clock-counter-clockwise-bold";
import IconCloud from "~icons/ph/cloud-fill";
import IconLocal from "~icons/ph/hard-drives-fill";
import IconHeart from "~icons/ph/heart-fill";
import IconMusic from "~icons/ph/music-notes-fill";
import IconEdit from "~icons/ph/note-pencil-fill";
import IconPlaylist from "~icons/ph/playlist-fill";

import { createClickOutside } from "~/hooks/click-outside";
import { createListNavigation } from "~/hooks/list-navigation";
import { cn } from "~/lib/cn";
import { t } from "~/lib/i18n";
import type { SongPool } from "~/lib/library/types";
import { playSound } from "~/lib/sound";
import { collectionsStore } from "~/stores/collections";
import { libraryStore } from "~/stores/library";

export function poolIcon(id: SongPool) {
  switch (id) {
    case "favorites":
      return IconHeart;
    case "local":
      return IconLocal;
    case "mixed":
      return IconMusic;
    case "usdb":
      return IconCloud;
    case "recent":
      return IconClock;
    default:
      return IconPlaylist;
  }
}

export function LibraryPopup(props: {
  onClose: () => void;
  onFilters: () => void;
  onQueue: () => void;
  onManage: () => void;
  status: string | null;
  reconnect?: () => void;
}) {
  let popup!: HTMLDivElement;
  const pools = libraryStore.pools;
  const manage = () => pools().length;
  const retry = createMemo(() => (props.status && props.reconnect ? props.status : null));
  createClickOutside(() => popup, props.onClose);

  // Moving focus only previews the choice in this menu. Don't reset the song strip
  // or restart audio while someone is moving down a long list of playlists.
  const activate = (index: number) => {
    const next = pools()[index];
    if (next) collectionsStore.setPool(next.id);
    else if (index === manage()) props.onManage();
    else if (retry()) props.reconnect?.();
    playSound("confirm");
    props.onClose();
  };
  const list = createListNavigation({
    layer: 1,
    get count() {
      return pools().length + (retry() ? 2 : 1);
    },
    actions: {
      back: props.onClose,
      filter: props.onFilters,
      "song-filter": props.onFilters,
      library: props.onClose,
      "open-queue": props.onQueue,
      menu: props.onClose,
    },
    onActivate: activate,
  });
  onSettled(() => {
    const index = pools().findIndex((p) => p.id === libraryStore.pool());
    if (index >= 0) list.select(index, "instant");
  });

  // Opening or keyboard scrolling can move a row under a resting pointer, and Chromium then
  // reports a hover. Only real pointer movement may take the selection from the keys.
  const hover = (index: number) => (event: PointerEvent) => {
    if ((event.movementX || event.movementY) && !list.isSelected(index)) list.set(index);
  };
  const row = (index: number) =>
    cn("flex w-full shrink-0 cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-left font-bold", {
      "gradient-sing bg-linear-to-r": list.isSelected(index),
      "bg-white/5": !list.isSelected(index),
    });
  return (
    <div ref={popup} class="absolute top-full left-0 z-20 mt-2">
      <div class="flex w-80 flex-col gap-2 rounded-2xl glass p-3 text-white transition-[opacity,translate] duration-200 ease-out starting:-translate-y-2.5 starting:opacity-0">
        <div class="flex items-center justify-between px-2 text-lg font-bold">
          {t("library.title")}
          <Show when={props.status && !props.reconnect}>
            <span class="text-sm text-white/75">{props.status}</span>
          </Show>
          <Show
            when={collectionsStore.skippedSync() && ["loading", "syncing", "ready"].includes(libraryStore.status())}
          >
            <span class="text-sm text-white/75">
              {t(libraryStore.status() === "loading" ? "library.loading" : "library.ready")}
            </span>
          </Show>
        </div>
        <div class="styled-scrollbars flex max-h-[28cqw] flex-col gap-1 overflow-y-auto">
          <For each={pools()} keyed={(entry) => entry.id}>
            {(entry, index) => {
              const heading = () =>
                entry().id === "favorites"
                  ? t("library.saved")
                  : playlistIdOf(entry().id) !== undefined && playlistIdOf(pools()[index() - 1]?.id ?? "") === undefined
                    ? t("library.playlists")
                    : null;
              return (
                <>
                  <Show when={heading()}>
                    {(label) => <span class="mt-2 px-2 text-sm text-white/60">{label()}</span>}
                  </Show>
                  <button
                    type="button"
                    ref={list.itemRef(index)}
                    class={row(index())}
                    aria-pressed={entry().id === libraryStore.pool() ? "true" : "false"}
                    onPointerMove={(event) => hover(index())(event)}
                    onClick={() => activate(index())}
                  >
                    <Dynamic component={poolIcon(entry().id)} class="shrink-0" />
                    <span class="min-w-0 grow truncate">{entry().label}</span>
                    <Show when={entry().id === libraryStore.pool()}>
                      <IconCheck class="shrink-0" />
                    </Show>
                  </button>
                </>
              );
            }}
          </For>
        </div>
        <button
          type="button"
          class={row(manage())}
          onPointerMove={(event) => hover(manage())(event)}
          onClick={() => activate(manage())}
        >
          <IconEdit />
          {t("library.manage")}
        </button>
        <Show when={retry()}>
          {(label) => (
            <button
              type="button"
              class={row(manage() + 1)}
              onPointerMove={(event) => hover(manage() + 1)(event)}
              onClick={() => activate(manage() + 1)}
            >
              <IconCloud />
              {label()}
            </button>
          )}
        </Show>
      </div>
    </div>
  );
}
