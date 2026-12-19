import { Dynamic } from "@solidjs/web";
import { playlistIdOf } from "@tuneperfect/webrtc/contracts/game";
import { type Component, For, Show } from "solid-js";
import IconBooks from "~icons/ph/books-bold";
import IconCheck from "~icons/ph/check-bold";
import IconClock from "~icons/ph/clock-counter-clockwise-bold";
import IconGlobe from "~icons/ph/globe-bold";
import IconHeart from "~icons/ph/heart-bold";
import IconPlaylist from "~icons/ph/playlist-bold";
import IconPlus from "~icons/ph/plus-bold";
import IconVinyl from "~icons/ph/vinyl-record-bold";

import Dialog from "~/components/ui/dialog";
import SectionHeading from "~/components/ui/section-heading";
import { cn } from "~/lib/cn";
import { t } from "~/lib/i18n";

type Icon = Component<{ class?: string }>;

/** Where songs come from, by the game's source ids, in this order. Unknown ones (a newer game) get the books. */
const POOLS: { id: string; icon: Icon }[] = [
  { id: "local", icon: IconVinyl },
  { id: "mixed", icon: IconBooks },
  { id: "usdb", icon: IconGlobe },
  { id: "favorites", icon: IconHeart },
  { id: "recent", icon: IconClock },
];

/** The icon of a song source: a pool's own, the playlist icon for every playlist. */
export const sourceIcon = (id: string | null | undefined): Icon =>
  id && playlistIdOf(id) !== undefined ? IconPlaylist : (POOLS.find((pool) => pool.id === id)?.icon ?? IconBooks);

/** Known pools in a fixed order, then any the app doesn't know yet. */
const poolRank = (id: string) => {
  const index = POOLS.findIndex((pool) => pool.id === id);
  return index === -1 ? POOLS.length : index;
};

export interface SourceOption {
  value: string;
  label: string;
  /** How many songs it has, once known. */
  count?: number;
}

/**
 * Where the songs come from: the pools first (local, with USDB, USDB, favorites, recently played), then the playlists
 * under their own heading, with a new one to start when `onCreate` is given.
 */
export default function SourceSheet(props: {
  title: string;
  options: SourceOption[];
  value: string | null | undefined;
  /** The picked source's colour: green for the phone's own list, yellow for the TV's. */
  accent: "green" | "yellow";
  onPick: (value: string) => void;
  onCreate?: () => void;
  onClose: () => void;
}) {
  const pools = () =>
    props.options
      .filter((option) => playlistIdOf(option.value) === undefined)
      .toSorted((a, b) => poolRank(a.value) - poolRank(b.value));
  const playlists = () => props.options.filter((option) => playlistIdOf(option.value) !== undefined);
  const pick = (value: string) => {
    props.onPick(value);
    props.onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && props.onClose()} title={props.title}>
      <div class="-mx-2 flex flex-col gap-1">
        <For each={pools()} keyed={(option) => option.value}>
          {(option) => (
            <SourceRow
              option={option()}
              selected={option().value === props.value}
              accent={props.accent}
              onPick={pick}
            />
          )}
        </For>
        <Show when={playlists().length > 0 || props.onCreate}>
          <SectionHeading level={3} class="mt-2 border-t border-white/10 px-3 pt-4 pb-1">
            {t("library.playlists")}
          </SectionHeading>
        </Show>
        <For each={playlists()} keyed={(option) => option.value}>
          {(option) => (
            <SourceRow
              option={option()}
              selected={option().value === props.value}
              accent={props.accent}
              onPick={pick}
            />
          )}
        </For>
        <Show when={props.onCreate}>
          {(create) => (
            <button
              type="button"
              class="flex min-h-13 shrink-0 cursor-pointer items-center gap-3 rounded-[12px] px-3 text-start font-bold text-green-300 transition-colors hover:bg-white/8"
              onClick={() => {
                create()();
                props.onClose();
              }}
            >
              <IconPlus class="shrink-0 text-xl" />
              <span class="min-w-0 grow truncate">{t("library.newPlaylist")}</span>
            </button>
          )}
        </Show>
      </div>
    </Dialog>
  );
}

function SourceRow(props: {
  option: SourceOption;
  selected: boolean;
  accent: "green" | "yellow";
  onPick: (value: string) => void;
}) {
  const accent = () => (props.accent === "green" ? "text-green-300" : "text-yellow-300");
  return (
    <button
      type="button"
      class={cn(
        "flex min-h-13 shrink-0 cursor-pointer items-center gap-3 rounded-[12px] px-3 text-start font-bold transition-colors hover:bg-white/8",
        { "bg-white/10": props.selected },
      )}
      aria-pressed={props.selected ? "true" : "false"}
      onClick={() => props.onPick(props.option.value)}
    >
      <Dynamic
        component={sourceIcon(props.option.value)}
        class={cn("shrink-0 text-xl", props.selected ? accent() : "text-white/60")}
      />
      <span class="min-w-0 grow truncate">{props.option.label}</span>
      <Show when={props.option.count !== undefined}>
        <span class="shrink-0 text-sm font-normal text-white/60 tabular-nums">{props.option.count}</span>
      </Show>
      <Show when={props.selected}>
        <IconCheck class={cn("shrink-0", accent())} />
      </Show>
    </button>
  );
}
