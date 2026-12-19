import type { JSX } from "@solidjs/web";
import { createMemo, For, Show } from "solid-js";

import { createClickOutside } from "~/hooks/click-outside";
import { createListNavigation } from "~/hooks/list-navigation";
import type { NavigationActions } from "~/hooks/navigation";
import { playSound } from "~/lib/sound";

import Plate from "../ui/plate";

export interface MenuPopupItem {
  label: JSX.Element;
  /** Key glyph(s) for the item's direct shortcut, if it has one. */
  hint?: JSX.Element;
  shortcut?: "open-queue" | "start-random-medley";
  /** Starts a group: a small heading above this item, e.g. the selected song's title. */
  heading?: string;
  /** Starts a group without a heading: a thin line above this item. */
  separated?: boolean;
  action: () => void;
}

interface MenuPopupProps {
  items: MenuPopupItem[];
  onClose: () => void;
  onLibrary: () => void;
}

/** Dropdown menu anchored below its trigger, driven by keyboard, gamepad or mouse. */
export function MenuPopup(props: MenuPopupProps) {
  let popupRef!: HTMLDivElement;
  createClickOutside(
    () => popupRef,
    () => props.onClose(),
  );

  // Build JSX labels under the menu owner rather than in the press handler.
  const items = createMemo(() => props.items);
  const activate = (index: number) => {
    const item = items()[index];
    props.onClose();
    item?.action();
    playSound("confirm");
  };
  const close = () => {
    props.onClose();
    playSound("confirm");
  };

  const list = createListNavigation({
    get count() {
      return items().length;
    },
    layer: 2,
    onActivate: activate,
    actions: () => {
      const actions: NavigationActions = { back: close, menu: close, library: props.onLibrary };
      for (const [index, item] of items().entries()) {
        if (!item.shortcut) continue;
        actions[item.shortcut] = () => activate(index);
      }
      return actions;
    },
  });

  return (
    <div class="absolute top-full right-0 z-20 mt-2" ref={popupRef}>
      {/* Slides in once opened; closing removes it at once (it's unmounted with its navigation). */}
      <div class="styled-scrollbars max-h-[38cqw] w-82 overflow-y-auto rounded-2xl glass p-2 transition-[opacity,translate] duration-200 ease-out starting:-translate-y-2.5 starting:opacity-0">
        <div class="flex flex-col gap-1">
          <For each={items()}>
            {(option, index) => (
              <>
                <Show when={option.heading}>
                  {(heading) => <span class="truncate px-2 pt-1 text-sm font-bold text-white/60">{heading()}</span>}
                </Show>
                <Show when={option.separated}>
                  <span class="mx-2 my-1 border-t border-white/10" />
                </Show>
                <Plate
                  as="button"
                  ref={list.itemRef(index)}
                  size="sm"
                  class="w-full"
                  gradient="gradient-sing"
                  selected={list.isSelected(index())}
                  pressed={list.isSelected(index()) && list.pressed()}
                  contentClass="flex items-center px-4 font-bold"
                  onClick={() => activate(index())}
                  onHoverMove={() => list.set(index())}
                >
                  <span class="flex w-full items-center justify-between gap-4">
                    <span>{option.label}</span>
                    <Show when={option.hint}>
                      <span class="flex items-center gap-1 text-sm opacity-80">{option.hint}</span>
                    </Show>
                  </span>
                </Plate>
              </>
            )}
          </For>
        </div>
      </div>
    </div>
  );
}
