import { Dynamic, type JSX } from "@solidjs/web";
import { type Extras, TEXT_MAX_LENGTH } from "@tuneperfect/webrtc/contracts/game";
import { type Component, createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import IconBooks from "~icons/ph/books-bold";
import IconCaretDown from "~icons/ph/caret-down-bold";
import IconCheck from "~icons/ph/check-bold";
import IconClock from "~icons/ph/clock-counter-clockwise-bold";
import IconGlobe from "~icons/ph/globe-bold";
import IconHeart from "~icons/ph/heart-bold";
import IconHeartFill from "~icons/ph/heart-fill";
import IconListPlus from "~icons/ph/list-plus-bold";
import IconMagnifyingGlass from "~icons/ph/magnifying-glass-bold";
import IconMusicNotes from "~icons/ph/music-notes-fill";
import IconPlaylist from "~icons/ph/playlist-bold";
import IconSliders from "~icons/ph/sliders-horizontal-bold";
import IconSortAscending from "~icons/ph/sort-ascending-bold";
import IconVinyl from "~icons/ph/vinyl-record-bold";
import IconX from "~icons/ph/x-bold";

import SongCover from "~/components/song-cover";
import { PlaylistSheet } from "~/components/song-library";
import Button from "~/components/ui/button";
import Dialog from "~/components/ui/dialog";
import SectionHeading from "~/components/ui/section-heading";
import { useGameConnection } from "~/contexts/game-client";
import { cn } from "~/lib/cn";
import { t } from "~/lib/i18n";
import { createLibrary, LibraryContext } from "~/lib/library";
import { useRemote } from "~/lib/remote";

type Icon = Component<{ class?: string }>;
type TextExtra = NonNullable<Extras["text"]>;
type SongsExtra = NonNullable<Extras["songs"]>;

/** Typing goes to the TV after this pause, so it isn't sent letter by letter. */
const TEXT_DEBOUNCE_MS = 200;

/**
 * What the TV wants typed (a search, a name), typed with the phone's keyboard. While it has focus
 * it shows what's typed, not the TV's echo.
 */
export function TextExtraField(props: {
  text: TextExtra;
  /** A search field: label as placeholder, with an icon. */
  search?: boolean;
  /** Instead of the game's label, e.g. to say the search is the TV's. */
  placeholder?: string;
  /** At the end of the field, e.g. what the search looks in. */
  trailing?: JSX.Element;
}) {
  const remote = useRemote();
  const [focused, setFocused] = createSignal(false);
  const [draft, setDraft] = createSignal("");
  /** Typing not sent yet. */
  let timer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(timer));

  const send = (value: string, surface = props.text.surface) => {
    clearTimeout(timer);
    timer = undefined;
    void remote.act({ type: "text", surface, value });
  };
  const value = () => (focused() ? draft() : props.text.value);

  // Another field on the TV: what was typed for the last one stays there (a password never shows here).
  // Through a memo: effects don't compare, and every game update brings a new state object, which would
  // otherwise throw away what's being typed.
  const surface = createMemo(() => props.text.surface);
  createEffect(
    surface,
    () => {
      clearTimeout(timer);
      timer = undefined;
      setDraft(props.text.value);
    },
    { defer: true },
  );

  return (
    <label class="flex flex-col gap-1.5">
      <Show when={!props.search}>
        <span class="text-sm font-bold text-white/70">{props.text.label}</span>
      </Show>
      <span class="flex h-12 items-center gap-2 rounded-[12px] bg-white/8 pr-1.5 pl-3 focus-within:ring-2 focus-within:ring-white/40">
        <Show when={props.search}>
          <IconMagnifyingGlass class="shrink-0 text-white/45" />
        </Show>
        <input
          // Not type="search": browsers add their own clear button next to ours.
          type={props.text.secret ? "password" : "text"}
          aria-label={props.placeholder ?? props.text.label}
          placeholder={props.search ? (props.placeholder ?? props.text.label) : undefined}
          class="min-w-0 grow bg-transparent text-white outline-none placeholder:text-white/40"
          value={value()}
          // The game's limit, but never more than an action may carry
          maxlength={Math.min(props.text.maxLength ?? TEXT_MAX_LENGTH, TEXT_MAX_LENGTH)}
          autocomplete="off"
          enterkeyhint={props.search ? "search" : "done"}
          onFocus={() => {
            setDraft(props.text.value);
            setFocused(true);
          }}
          onBlur={() => {
            // Only what's still waiting: resending the draft could undo a newer change on the TV.
            if (timer !== undefined) send(draft());
            setFocused(false);
          }}
          onInput={(event) => {
            const next = event.currentTarget.value;
            const surface = props.text.surface;
            setDraft(next);
            clearTimeout(timer);
            timer = setTimeout(() => send(next, surface), TEXT_DEBOUNCE_MS);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
        />
        <Show when={value() && !props.text.secret}>
          <button
            type="button"
            aria-label={t("remote.clearText")}
            class="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-[8px] text-white/60 hover:bg-white/10"
            // Before the field loses focus, so the cleared draft is what's sent.
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => {
              setDraft("");
              send("");
            }}
          >
            <IconX />
          </button>
        </Show>
        {props.trailing}
      </span>
    </label>
  );
}

/** Where the TV's songs come from, by the game's pool ids. Unknown ones (a newer game) get the books. */
const POOLS: { id: string; icon: Icon }[] = [
  { id: "local", icon: IconVinyl },
  { id: "mixed", icon: IconBooks },
  { id: "usdb", icon: IconGlobe },
  { id: "favorites", icon: IconHeart },
  { id: "recent", icon: IconClock },
];
const PLAYLIST_POOL = "playlist:";
const poolIcon = (id: string | null | undefined): Icon =>
  id?.startsWith(PLAYLIST_POOL) ? IconPlaylist : (POOLS.find((pool) => pool.id === id)?.icon ?? IconBooks);
/** Known pools in a fixed order, then any the app doesn't know yet. */
const poolRank = (id: string) => {
  const index = POOLS.findIndex((pool) => pool.id === id);
  return index === -1 ? POOLS.length : index;
};

/**
 * The song select: the song on the TV with what you can do with it, its search (typed here, in a chosen
 * field), and where its songs come from, its sort and filters, each picked in a sheet. Active filters stay
 * visible and come off with a tap.
 */
export function SongsStrip(props: { songs: SongsExtra; text?: TextExtra }) {
  const remote = useRemote();
  const [sheet, setSheet] = createSignal<"scope" | "sort" | "filters" | "source" | null>(null);
  const surface = () => props.songs.surface;
  const pool = () => props.songs.filters.find((item) => item.id === "pool");
  // The pool travels in the existing extras format for older phones, but is a separate choice.
  const filters = createMemo(() => props.songs.filters.filter((candidate) => candidate.id !== "pool"));
  const active = () => filters().filter((candidate) => candidate.value !== null);
  const setFilter = (id: string, value: string | null) =>
    void remote.act({ type: "songs.filter", surface: surface(), filter: id, value });
  const close = () => setSheet(null);
  const sortLabel = () => labelOf(props.songs.sorts, props.songs.sort);

  return (
    <div class="flex flex-col gap-2">
      <SongCard songs={props.songs} />

      <Show when={props.text}>
        {(text) => (
          <TextExtraField
            text={text()}
            search
            placeholder={t("remote.songs.searchOnTv")}
            trailing={
              // Older games don't say which field the search looks in.
              <Show when={props.songs.scopes?.length}>
                <button
                  type="button"
                  aria-haspopup="dialog"
                  aria-label={`${t("remote.songs.searchIn")}: ${labelOf(props.songs.scopes ?? [], props.songs.scope)}`}
                  class="flex h-9 max-w-[45%] shrink-0 cursor-pointer items-center gap-1.5 rounded-[9px] bg-white/10 pr-2 pl-3 text-sm font-bold transition-colors hover:bg-white/15"
                  onClick={() => setSheet("scope")}
                >
                  <span class="truncate">{labelOf(props.songs.scopes ?? [], props.songs.scope)}</span>
                  <IconCaretDown class="shrink-0 text-xs text-white/60" />
                </button>
              </Show>
            }
          />
        )}
      </Show>

      <div class="flex gap-2">
        <Show when={pool()}>
          {(source) => (
            <RowButton
              class="grow justify-start"
              label={`${t("remote.songs.source")}: ${labelOf(source().options, source().value)}`}
              onClick={() => setSheet("source")}
            >
              <Dynamic component={poolIcon(source().value)} class="shrink-0 text-lg text-yellow-300" />
              <span class="min-w-0 grow truncate text-start">{labelOf(source().options, source().value)}</span>
              <IconCaretDown class="shrink-0 text-xs text-white/60" />
            </RowButton>
          )}
        </Show>
        <RowButton
          class={cn({ "grow justify-start": !pool() })}
          label={`${t("remote.songs.sort")}: ${sortLabel()}`}
          onClick={() => setSheet("sort")}
        >
          <IconSortAscending class="shrink-0 text-lg" />
          <span class="truncate">{sortLabel()}</span>
        </RowButton>
        <Show when={filters().length > 0}>
          <RowButton
            label={active().length > 0 ? `${t("remote.songs.filters")}: ${active().length}` : t("remote.songs.filters")}
            onClick={() => setSheet("filters")}
          >
            <IconSliders class="shrink-0 text-lg" />
            <Show when={active().length > 0}>
              <span class="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-[6px] bg-white px-1 text-xs font-black text-slate-900 tabular-nums">
                {active().length}
              </span>
            </Show>
          </RowButton>
        </Show>
      </div>

      <Show when={active().length > 0}>
        <div class="flex flex-wrap gap-2">
          <For each={active()}>
            {(item) => (
              <Chip
                active
                label={labelOf(item.options, item.value)}
                action={t("songs.removeFilter", { label: labelOf(item.options, item.value) })}
                trailing={<IconX class="shrink-0 text-sm opacity-70" />}
                onClick={() => setFilter(item.id, null)}
              />
            )}
          </For>
        </div>
      </Show>

      <Show when={sheet() === "scope"}>
        <OptionSheet
          title={t("remote.songs.searchIn")}
          options={props.songs.scopes ?? []}
          value={props.songs.scope}
          onPick={(scope) => void remote.act({ type: "songs.scope", surface: surface(), scope })}
          onClose={close}
        />
      </Show>
      <Show when={sheet() === "sort"}>
        <OptionSheet
          title={t("remote.songs.sort")}
          options={props.songs.sorts}
          value={props.songs.sort}
          onPick={(sort) => void remote.act({ type: "songs.sort", surface: surface(), sort })}
          onClose={close}
        />
      </Show>
      <Show when={sheet() === "source" && pool()}>
        {(source) => (
          <SourceSheet
            options={source().options}
            value={source().value}
            onPick={(value) => setFilter("pool", value)}
            onClose={close}
          />
        )}
      </Show>
      <Show when={sheet() === "filters"}>
        <FilterSheet filters={filters()} onClose={close} onFilter={setFilter} />
      </Show>
    </div>
  );
}

const labelOf = (options: { value: string; label: string }[], value: string | null | undefined) =>
  options.find((option) => option.value === value)?.label ?? value ?? "";

/**
 * The song on the TV, with buttons for what the game lets you do with it: favorite, queue and (with full
 * control of the TV's library) save to a playlist. Older games leave some out, and so does this card.
 */
function SongCard(props: { songs: SongsExtra }) {
  const remote = useRemote();
  // Saving the TV's song to a playlist, like on the Songs page. Only games with the library answer.
  const library = createLibrary();
  const client = useGameConnection();
  const hasActions = () => props.songs.favorite !== undefined || props.songs.queued !== undefined || library.full();
  /** Whether the last song had buttons: while nothing matches, the card keeps their room, so nothing below moves. */
  const hadActions = createMemo<boolean>((previous) => (props.songs.song ? hasActions() : (previous ?? false)));

  return (
    <div class="flex flex-col gap-2 rounded-[14px] bg-white/7 p-2">
      <Show
        when={props.songs.song}
        fallback={
          <>
            <div class="flex h-11 items-center gap-3">
              <span
                class="flex size-11 shrink-0 items-center justify-center rounded-[8px] bg-white/8"
                aria-hidden="true"
              >
                <IconMusicNotes class="text-white/25" />
              </span>
              <span class="flex min-w-0 grow flex-col">
                <span class="truncate font-bold text-white/70">{t("songs.noResults")}</span>
                <span class="truncate text-sm text-white/45">{t("remote.songs.noResultsHint")}</span>
              </span>
            </div>
            <Show when={hadActions()}>
              <div class="h-10" aria-hidden="true" />
            </Show>
          </>
        }
      >
        {(song) => (
          <>
            <div class="flex h-11 items-center gap-3">
              <SongCover hash={song().hash} url={song().coverUrl} client={client()} class="size-11 rounded-[8px]" />
              <span class="flex min-w-0 grow flex-col">
                <span class="truncate text-[17px] leading-snug font-bold">{song().title}</span>
                <span class="truncate text-sm text-white/60">{song().artist}</span>
              </span>
            </div>
            <Show when={hasActions()}>
              <div class="flex gap-1.5">
                <Show when={props.songs.favorite !== undefined}>
                  <SongButton
                    label={t(props.songs.favorite ? "remote.songs.unfavorite" : "remote.songs.favorite")}
                    pressed={props.songs.favorite}
                    onClick={() =>
                      void remote.act({
                        type: "songs.favorite",
                        surface: surface(),
                        hash: song().hash,
                        favorite: !props.songs.favorite,
                      })
                    }
                  >
                    <Show when={props.songs.favorite} fallback={<IconHeart />}>
                      <IconHeartFill class="text-red-400" />
                    </Show>
                    <span class="truncate">{t("remote.songs.favoriteButton")}</span>
                  </SongButton>
                </Show>
                <Show when={props.songs.queued !== undefined}>
                  <SongButton
                    done={props.songs.queued}
                    label={props.songs.queued ? t("queue.queued") : t("queue.addSong", { title: song().title })}
                    onClick={() => void remote.act({ type: "songs.queue", surface: surface(), hash: song().hash })}
                  >
                    <Show when={props.songs.queued} fallback={<IconListPlus />}>
                      <IconCheck class="text-green-300" />
                    </Show>
                    <span class="truncate">
                      {props.songs.queued ? t("queue.queued") : t("remote.songs.queueButton")}
                    </span>
                  </SongButton>
                </Show>
                {/* The TV's song menu is the Menu button above. Saving to a playlist happens right here. */}
                <Show when={library.full()}>
                  <SongButton
                    label={t("library.addToPlaylist")}
                    onClick={() => library.pick({ songId: song().hash, title: song().title })}
                  >
                    <IconPlaylist />
                    <span class="truncate">{t("remote.songs.playlistButton")}</span>
                  </SongButton>
                </Show>
              </div>
            </Show>
          </>
        )}
      </Show>
      <LibraryContext value={library}>
        <PlaylistSheet />
      </LibraryContext>
    </div>
  );

  function surface() {
    return props.songs.surface;
  }
}

/** A labelled button in the song card. `done` shows a finished state (queued): it's disabled but not dimmed. */
function SongButton(props: {
  label: string;
  pressed?: boolean;
  done?: boolean;
  onClick: () => void;
  children: JSX.Element;
}) {
  return (
    <button
      type="button"
      aria-label={props.label}
      aria-pressed={props.pressed === undefined ? undefined : props.pressed ? "true" : "false"}
      disabled={props.done}
      class="flex h-10 min-w-0 flex-1 basis-0 cursor-pointer items-center justify-center gap-1.5 rounded-[10px] bg-white/8 px-2 text-[13px] font-bold transition-[scale,background-color] select-none hover:bg-white/12 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white active:scale-[0.97] disabled:cursor-default disabled:active:scale-100 [&>svg]:shrink-0 [&>svg]:text-[17px]"
      onClick={() => props.onClick()}
    >
      {props.children}
    </button>
  );
}

/** A 44px setting in the row under the search: tapping opens its sheet. */
function RowButton(props: { label: string; class?: string; onClick: () => void; children: JSX.Element }) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-label={props.label}
      class={cn(
        "flex h-11 min-w-0 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-[12px] bg-white/8 px-3 text-sm font-bold transition-[scale,background-color] select-none hover:bg-white/12 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white active:scale-[0.97]",
        props.class,
      )}
      onClick={() => props.onClick()}
    >
      {props.children}
    </button>
  );
}

/**
 * Where the TV's songs come from, as the game offers them: its own pools first (local, with USDB, USDB, favorites,
 * recently played), then its playlists under their own heading. Picking one changes the TV's song list.
 */
function SourceSheet(props: {
  options: { value: string; label: string }[];
  value: string | null;
  onPick: (value: string) => void;
  onClose: () => void;
}) {
  const pools = () =>
    props.options
      .filter((option) => !option.value.startsWith(PLAYLIST_POOL))
      .toSorted((a, b) => poolRank(a.value) - poolRank(b.value));
  const playlists = () => props.options.filter((option) => option.value.startsWith(PLAYLIST_POOL));
  const pick = (value: string) => {
    props.onPick(value);
    props.onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && props.onClose()} title={t("remote.songs.source")}>
      <div class="-mx-2 flex flex-col gap-1">
        <For each={pools()} keyed={(option) => option.value}>
          {(option) => <SourceRow option={option()} selected={option().value === props.value} onPick={pick} />}
        </For>
        <Show when={playlists().length > 0}>
          <SectionHeading level={3} class="mt-2 border-t border-white/10 px-3 pt-4 pb-1">
            {t("library.playlists")}
          </SectionHeading>
          <For each={playlists()} keyed={(option) => option.value}>
            {(option) => <SourceRow option={option()} selected={option().value === props.value} onPick={pick} />}
          </For>
        </Show>
      </div>
    </Dialog>
  );
}

function SourceRow(props: {
  option: { value: string; label: string };
  selected: boolean;
  onPick: (value: string) => void;
}) {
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
        component={poolIcon(props.option.value)}
        class={cn("shrink-0 text-xl", props.selected ? "text-yellow-300" : "text-white/60")}
      />
      <span class="min-w-0 grow truncate">{props.option.label}</span>
      <Show when={props.selected}>
        <IconCheck class="shrink-0 text-yellow-300" />
      </Show>
    </button>
  );
}

/** Pick one option; the sheet closes on picking. */
export function OptionSheet(props: {
  title: string;
  options: { value: string; label: string }[];
  value: string | undefined;
  onPick: (value: string) => void;
  onClose: () => void;
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && props.onClose()} title={props.title}>
      <div class="-mx-2 flex flex-col gap-1">
        <For each={props.options}>
          {(option) => (
            <button
              type="button"
              class={cn(
                "flex min-h-12 shrink-0 cursor-pointer items-center gap-3 rounded-[12px] px-3 text-start font-bold transition-colors hover:bg-white/8",
                { "bg-white/10": option.value === props.value },
              )}
              aria-pressed={option.value === props.value ? "true" : "false"}
              onClick={() => {
                props.onPick(option.value);
                props.onClose();
              }}
            >
              <span class="min-w-0 grow truncate">{option.label}</span>
              <Show when={option.value === props.value}>
                <IconCheck class="shrink-0" />
              </Show>
            </button>
          )}
        </For>
      </div>
    </Dialog>
  );
}

/** A filter with its options, as the game sends them: `value` is null while it's off. */
export interface FilterField {
  id: string;
  label: string;
  value: string | null;
  options: { value: string; label: string }[];
}

/** Every filter in one sheet, each as a row of options: a tap applies it (on the TV, or to a list on the phone). */
export function FilterSheet(props: {
  filters: FilterField[];
  onClose: () => void;
  onFilter: (id: string, value: string | null) => void;
}) {
  const anyActive = () => props.filters.some((item) => item.value !== null);

  return (
    <Dialog open onOpenChange={(open) => !open && props.onClose()} title={t("remote.songs.filters")}>
      <div class="flex flex-col gap-4">
        <For each={props.filters}>
          {(item) => (
            <Section label={item.label}>
              <Chip
                active={item.value === null}
                label={t("remote.songs.any")}
                onClick={() => props.onFilter(item.id, null)}
              />
              <For each={item.options}>
                {(option) => (
                  <Chip
                    active={item.value === option.value}
                    label={option.label}
                    onClick={() => props.onFilter(item.id, option.value)}
                  />
                )}
              </For>
            </Section>
          )}
        </For>
        <Show when={anyActive()}>
          <Button
            class="shrink-0 text-red-300"
            onClick={() => {
              for (const item of props.filters) if (item.value !== null) props.onFilter(item.id, null);
            }}
          >
            {t("remote.songs.clearFilters")}
          </Button>
        </Show>
      </div>
    </Dialog>
  );
}

/** A heading with its options in one row; long lists (genres) scroll sideways. */
function Section(props: { label: string; children: JSX.Element }) {
  return (
    <section class="flex flex-col gap-2">
      <SectionHeading level={3}>{props.label}</SectionHeading>
      <Row>{props.children}</Row>
    </section>
  );
}

/** Options wrapped onto as many lines as they need: nothing in a sheet scrolls sideways. */
function Row(props: { children: JSX.Element }) {
  return <div class="flex flex-wrap gap-2">{props.children}</div>;
}

/** Never wider than its row: a long name (an edition, a genre) ends in "…" and keeps its full text as a tooltip. */
export function Chip(props: {
  active?: boolean;
  label: string;
  /**
   * What a tap does, when the label alone doesn't say (a chip that removes its filter). Without it the chip is an
   * option that is either picked or not, and says so (`aria-pressed`).
   */
  action?: string;
  trailing?: JSX.Element;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={props.label}
      aria-label={props.action}
      aria-pressed={props.action ? undefined : props.active ? "true" : "false"}
      class={cn(
        "flex h-9 max-w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-[10px] px-3 text-sm font-bold transition-colors",
        { "bg-white text-slate-900": props.active, "bg-white/8 hover:bg-white/12": !props.active },
      )}
      onClick={() => props.onClick()}
    >
      <span class="min-w-0 truncate">{props.label}</span>
      {props.trailing}
    </button>
  );
}
