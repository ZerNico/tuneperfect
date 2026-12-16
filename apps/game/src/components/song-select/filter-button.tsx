import IconFilter from "~icons/ph/sliders-horizontal-bold";

import { t } from "~/lib/i18n";

import ChipButton from "../ui/chip-button";
import { SongShortcut } from "./song-shortcut";

interface FilterButtonProps {
  onClick: () => void;
  /** Shown briefly instead of the title, e.g. after a quick sort change. */
  status?: string | null;
}

export function FilterButton(props: FilterButtonProps) {
  return (
    <ChipButton
      icon={IconFilter}
      label={t("sing.filter.title")}
      hint={<SongShortcut action="filter" />}
      onClick={() => props.onClick()}
    >
      <output class="contents">{props.status ?? t("sing.filter.title")}</output>
    </ChipButton>
  );
}
