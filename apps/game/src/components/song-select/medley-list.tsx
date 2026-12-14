import { createEffect, createMemo, For, Show } from "solid-js";
import IconTriangleDown from "~icons/ph/caret-down-fill";
import IconTriangleUp from "~icons/ph/caret-up-fill";
import IconX from "~icons/ph/x-bold";
import IconDownArrowKey from "~icons/sing/down-arrow-key";
import IconF2Key from "~icons/sing/f2-key";
import IconGamepadDPad from "~icons/sing/gamepad-dpad";
import IconGamepadLT from "~icons/sing/gamepad-lt";
import IconGamepadRStick from "~icons/sing/gamepad-rstick";
import IconPageDownKey from "~icons/sing/page-down-key";
import IconPageUpKey from "~icons/sing/page-up-key";
import IconUpArrowKey from "~icons/sing/up-arrow-key";

import { createListNavigation } from "~/hooks/list-navigation";
import { cn } from "~/lib/cn";
import { effectsEnabled } from "~/lib/fx";
import { t } from "~/lib/i18n";
import { createPresenceList } from "~/lib/presence";
import type { LocalSong } from "~/lib/ultrastar/song";

import KeyGlyph from "../ui/key-glyph";

interface MedleyListProps {
  songs: LocalSong[];
  onRemove: (index: number) => void;
  /** The selected entry, for removing it by key (the screen owns that key, so it's there with an empty medley too). */
  onSelectedChange?: (index: number) => void;
  onStart?: () => void;
  useAlternativeNavigation?: boolean;
}

export function MedleyList(props: MedleyListProps) {
  const list = createListNavigation({
    get count() {
      return props.songs.length;
    },
    get keys() {
      return props.useAlternativeNavigation ? (["medley-up", "medley-down"] as const) : (["up", "down"] as const);
    },
    sound: false,
  });
  createEffect(list.position, (position) => {
    props.onSelectedChange?.(position);
  });

  // Select a newly added song; keep the selection on the list when songs are removed.
  createEffect(
    () => props.songs.length,
    (newLength, oldLength) => {
      if (oldLength === undefined || newLength === oldLength) return;
      if (newLength > oldLength) list.select(newLength - 1);
      else list.scrollToSelected();
    },
  );

  // A song can be in the medley more than once: the nth time it's there is its own row.
  const entries = createMemo(() => {
    const seen = new Map<string, number>();
    return props.songs.map((song, index) => {
      const count = seen.get(song.txtPath) ?? 0;
      seen.set(song.txtPath, count + 1);
      return { song, index, key: `${song.txtPath}#${count}` };
    });
  });
  // Rows fade in when added and fade out when removed, instead of popping (without effects, they just pop).
  const ROW_MS = 200;
  const rows = createPresenceList(entries, (entry) => entry.key, ROW_MS);

  const UpKeyIcon = () => (
    <Show
      when={props.useAlternativeNavigation}
      fallback={<KeyGlyph keyboard={IconUpArrowKey} gamepad={IconGamepadDPad} class="text-sm" />}
    >
      <KeyGlyph keyboard={IconPageUpKey} gamepad={IconGamepadRStick} class="text-sm" />
    </Show>
  );

  const DownKeyIcon = () => (
    <Show
      when={props.useAlternativeNavigation}
      fallback={<KeyGlyph keyboard={IconDownArrowKey} gamepad={IconGamepadDPad} class="text-sm" />}
    >
      <KeyGlyph keyboard={IconPageDownKey} gamepad={IconGamepadRStick} class="text-sm" />
    </Show>
  );

  return (
    <div class="h-full w-[24cqw]">
      <div class="flex h-full flex-col gap-3 rounded-[1.4cqw] glass p-4">
        <div class="flex items-center justify-between gap-3">
          <div class="flex min-w-0 items-baseline gap-3">
            <span class="text-2xl font-bold">{t("sing.medley.title")}</span>
            <span class="shrink-0 text-sm font-bold text-white/60">
              {props.songs.length === 1
                ? t("sing.songCount.one", { count: 1 })
                : t("sing.songCount.other", { count: props.songs.length })}
            </span>
          </div>
          <button
            type="button"
            class="flex shrink-0 cursor-pointer items-center gap-1.5 transition-[opacity,scale] hover:opacity-75 active:scale-95"
            onClick={() => list.move(-1)}
          >
            <UpKeyIcon />
            <IconTriangleUp class="text-lg" />
          </button>
        </div>

        <div class="relative min-h-0 flex-1">
          <div class="styled-scrollbars absolute flex h-full w-full flex-col gap-2 overflow-x-hidden overflow-y-auto px-1 py-1">
            <For each={rows()} keyed={(row) => row.item.key}>
              {(row) => {
                const entry = () => row().item;
                const leaving = () => row().leaving;
                const index = () => entry().index;
                const isSelected = () => !leaving() && list.isSelected(index());
                return (
                  <div
                    // A leaving row is no longer in the list: nothing scrolls to it or acts on it.
                    ref={list.itemRef(() => (leaving() ? -1 : index()))}
                    class={cn("shrink-0", {
                      "transition-opacity duration-200 ease-out starting:opacity-0": effectsEnabled(),
                      "pointer-events-none opacity-0": leaving(),
                      hidden: leaving() && !effectsEnabled(),
                    })}
                  >
                    <div
                      class={cn(
                        "group flex h-[3.6cqw] items-center gap-3 rounded-[0.8cqw] pr-2 pl-3 transition-[background] duration-200",
                        {
                          "bg-white/8 ring-1 ring-white/10 ring-inset": !isSelected(),
                          "gradient-sing bg-linear-to-r": isSelected(),
                        },
                      )}
                      onClick={() => list.set(index())}
                    >
                      <span class="w-5 shrink-0 text-center text-lg font-black tabular-nums">{index() + 1}</span>
                      <div class="size-[2.6cqw] shrink-0 overflow-hidden rounded-md bg-black/40">
                        <Show when={entry().song.coverUrl}>
                          {(url) => <img src={url()} alt="" class="size-full object-cover" draggable={false} />}
                        </Show>
                      </div>
                      <div class="min-w-0 grow">
                        <div class="truncate text-sm font-bold">{entry().song.title}</div>
                        <div class="truncate text-xs text-white/70">{entry().song.artist}</div>
                      </div>
                      <div
                        class={cn(
                          "flex shrink-0 items-center gap-1 opacity-0 transition-opacity duration-200 group-hover:opacity-100",
                          { "opacity-100": isSelected() },
                        )}
                      >
                        <Show when={isSelected()}>
                          <KeyGlyph keyboard={IconF2Key} gamepad={IconGamepadLT} class="text-xs" />
                        </Show>
                        <button
                          type="button"
                          aria-label={t("common.remove")}
                          class="flex size-6 cursor-pointer items-center justify-center rounded-md bg-black/40 transition-[background-color,scale] hover:bg-black/60 active:scale-95"
                          onClick={(e) => {
                            e.stopPropagation();
                            props.onRemove(index());
                          }}
                        >
                          <IconX class="text-sm" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              }}
            </For>
          </div>
        </div>

        <div class="flex items-center justify-between gap-3">
          <Show when={props.onStart}>
            <button
              type="button"
              class="gradient-sing flex h-10 grow cursor-pointer items-center justify-center rounded-[0.8cqw] bg-linear-to-r px-4 text-sm font-bold focus-glow transition-[scale] active:scale-95"
              onClick={() => props.onStart?.()}
            >
              {t("sing.menu.startMedley")}
            </button>
          </Show>
          <button
            type="button"
            class="ml-auto flex shrink-0 cursor-pointer items-center gap-1.5 transition-[opacity,scale] hover:opacity-75 active:scale-95"
            onClick={() => list.move(1)}
          >
            <DownKeyIcon />
            <IconTriangleDown class="text-lg" />
          </button>
        </div>
      </div>
    </div>
  );
}
