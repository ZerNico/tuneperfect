import { Show } from "solid-js";
import IconSearch from "~icons/ph/magnifying-glass-bold";

import type { SearchFieldScope } from "~/hooks/use-song-filter";
import { cn } from "~/lib/cn";
import { t } from "~/lib/i18n";

import ChipButton from "../ui/chip-button";
import { SCOPE_OPTIONS } from "./search-popup";
import { SongShortcut } from "./song-shortcut";

interface SearchButtonProps {
  searchQuery: string;
  searchFieldScope: SearchFieldScope;
  onClick: () => void;
}

export function SearchButton(props: SearchButtonProps) {
  const scopeLabel = () => SCOPE_OPTIONS.find((option) => option.value === props.searchFieldScope)?.label();

  return (
    <ChipButton
      class="w-[16cqw] min-w-[6cqw] shrink"
      icon={IconSearch}
      label={t("sing.search")}
      hint={<SongShortcut action="search" />}
      onClick={() => props.onClick()}
    >
      <span class={cn("grow truncate text-start", { "font-semibold text-white/60": !props.searchQuery })}>
        {props.searchQuery || t("sing.search")}
      </span>
      <Show when={props.searchQuery}>
        <span class="shrink-0 rounded-[0.3cqw] bg-white/20 px-[0.5cqw] py-[0.1cqw] text-[0.75cqw]">{scopeLabel()}</span>
      </Show>
    </ChipButton>
  );
}
