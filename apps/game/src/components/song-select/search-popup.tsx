import { Show, onSettled } from "solid-js";
import IconTriangleLeft from "~icons/ph/caret-left-fill";
import IconTriangleRight from "~icons/ph/caret-right-fill";
import IconF6Key from "~icons/sing/f6-key";
import IconF7Key from "~icons/sing/f7-key";
import IconGamepadLB from "~icons/sing/gamepad-lb";
import IconGamepadRB from "~icons/sing/gamepad-rb";

import KeyGlyph from "~/components/ui/key-glyph";
import { VirtualKeyboard } from "~/components/ui/virtual-keyboard";
import { createClickOutside } from "~/hooks/click-outside";
import { keyMode, useNavigation } from "~/hooks/navigation";
import type { SearchFieldScope } from "~/hooks/use-song-filter";
import { t } from "~/lib/i18n";

interface SearchPopupProps {
  searchQuery: string;
  searchFieldScope: SearchFieldScope;
  onSearchQuery: (query: string) => void;
  onSearchFieldScope: (scope: SearchFieldScope) => void;
  onClose: () => void;
}

export const SCOPE_OPTIONS: { value: SearchFieldScope; label: () => string }[] = [
  { value: "all", label: () => t("sing.filter.all") },
  { value: "artist", label: () => t("sing.sort.artist") },
  { value: "title", label: () => t("sing.sort.title") },
  { value: "year", label: () => t("sing.sort.year") },
  { value: "genre", label: () => t("sing.filter.genre") },
  { value: "language", label: () => t("sing.filter.language") },
  { value: "edition", label: () => t("sing.filter.edition") },
  { value: "creator", label: () => t("sing.filter.creator") },
];

export function SearchPopup(props: SearchPopupProps) {
  let searchRef!: HTMLInputElement;
  let popupRef!: HTMLDivElement;

  createClickOutside(
    () => popupRef,
    () => props.onClose(),
  );

  const onInput = (e: InputEvent & { currentTarget: HTMLInputElement }) => {
    props.onSearchQuery(e.currentTarget.value);
  };

  const moveScope = (direction: "left" | "right") => {
    const currentIndex = SCOPE_OPTIONS.findIndex((option) => option.value === props.searchFieldScope);
    const newIndex = (currentIndex + (direction === "left" ? -1 : 1) + SCOPE_OPTIONS.length) % SCOPE_OPTIONS.length;
    const newOption = SCOPE_OPTIONS[newIndex];
    if (newOption) {
      props.onSearchFieldScope(newOption.value);
    }
  };

  useNavigation({
    layer: 1,
    actions: {
      back: () => props.onClose(),
      // X is the on-screen keyboard's Delete. View (random) closes Search on gamepad, like it opened it.
      search: (event) => {
        if (event.origin !== "gamepad") props.onClose();
      },
      random: (event) => {
        if (event.origin === "gamepad") props.onClose();
      },
      "filter-left": () => moveScope("left"),
      "filter-right": () => moveScope("right"),
      confirm: {
        // Enter closes; space types, and the gamepad's confirm belongs to the virtual keyboard.
        up: (event) => {
          if (event.origin === "gamepad" || event.originalKey === " ") return;
          props.onClose();
        },
      },
    },
  });

  onSettled(() => {
    searchRef.focus();
  });

  const currentScopeLabel = () =>
    SCOPE_OPTIONS.find((option) => option.value === props.searchFieldScope)?.label() || t("sing.filter.all");

  return (
    <div class="absolute top-full left-0 z-20 mt-2" ref={popupRef}>
      {/* Slides in once opened; closing removes it at once (it's unmounted with its navigation). */}
      <div class="w-max min-w-96 rounded-2xl glass p-4 text-white transition-[opacity,translate] duration-200 ease-out starting:-translate-y-2.5 starting:opacity-0">
        <div class="space-y-3">
          <div class="flex items-center justify-between">
            <div class="flex items-center gap-2">
              <KeyGlyph keyboard={IconF6Key} gamepad={IconGamepadLB} class="text-sm" />
              <button
                type="button"
                class="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md bg-white/10 transition-transform hover:opacity-75 active:scale-95"
                // Keep typing in the field after changing the scope by mouse.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => moveScope("left")}
              >
                <IconTriangleLeft class="text-xs" />
              </button>
            </div>

            <div class="flex justify-center">
              <div class="rounded-md bg-white/10 px-3 py-1">
                <span class="text-sm font-bold text-white">{currentScopeLabel()}</span>
              </div>
            </div>

            <div class="flex items-center gap-2">
              <button
                type="button"
                class="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md bg-white/10 transition-transform hover:opacity-75 active:scale-95"
                // Keep typing in the field after changing the scope by mouse.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => moveScope("right")}
              >
                <IconTriangleRight class="text-xs" />
              </button>
              <KeyGlyph keyboard={IconF7Key} gamepad={IconGamepadRB} class="text-sm" />
            </div>
          </div>

          <input
            value={props.searchQuery}
            onInput={onInput}
            ref={searchRef}
            type="text"
            placeholder={t("sing.search")}
            aria-label={t("sing.search")}
            class="focus:gradient-sing w-full rounded-lg bg-white/10 px-3 py-2 font-bold text-white placeholder-white/50 transition-colors focus:bg-linear-to-r focus:outline-none"
          />
        </div>

        <Show when={keyMode() === "gamepad"}>
          <div class="mt-4 flex justify-center">
            <VirtualKeyboard embedded inputRef={searchRef} layer={1} onClose={props.onClose} />
          </div>
        </Show>
      </div>
    </div>
  );
}
