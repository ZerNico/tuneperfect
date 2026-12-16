import type { JSX } from "@solidjs/web";
import { type Extras, TEXT_MAX_LENGTH } from "@tuneperfect/webrtc/contracts/game";
import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import IconBooks from "~icons/ph/books-fill";
import IconCheck from "~icons/ph/check-bold";
import IconOptions from "~icons/ph/dots-three-bold";
import IconHeart from "~icons/ph/heart-bold";
import IconHeartFill from "~icons/ph/heart-fill";
import IconListPlus from "~icons/ph/list-plus-bold";
import IconMagnifyingGlass from "~icons/ph/magnifying-glass-bold";
import IconMusicNotes from "~icons/ph/music-notes-fill";
import IconSliders from "~icons/ph/sliders-horizontal-bold";
import IconSortAscending from "~icons/ph/sort-ascending-bold";
import IconX from "~icons/ph/x-bold";

import SongCover from "~/components/song-cover";
import Dialog from "~/components/ui/dialog";
import { useGameConnection } from "~/contexts/game-client";
import { cn } from "~/lib/cn";
import { t } from "~/lib/i18n";
import { useRemote } from "~/lib/remote";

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
        <span class="text-sm font-bold text-white/60">{props.text.label}</span>
      </Show>
      <span class="flex h-12 items-center gap-2 rounded-[12px] bg-white/8 pr-1.5 pl-3 focus-within:ring-2 focus-within:ring-white/40">
        <Show when={props.search}>
          <IconMagnifyingGlass class="shrink-0 text-white/45" />
        </Show>
        <input
          // Not type="search": browsers add their own clear button next to ours.
          type={props.text.secret ? "password" : "text"}
          aria-label={props.text.label}
          placeholder={props.search ? props.text.label : undefined}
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

/**
 * The song select: the song on the TV, its search (typed here, in a chosen field) and its sort and
 * filters, each picked in a sheet. Active filters stay visible and come off with a tap.
 */
export function SongsStrip(props: { songs: SongsExtra; text?: TextExtra }) {
  const remote = useRemote();
  const client = useGameConnection();
  const [sheet, setSheet] = createSignal<"scope" | "sort" | "filters" | "library" | null>(null);
  const surface = () => props.songs.surface;
  const pool = () => props.songs.filters.find((item) => item.id === "pool");
  // The pool travels in the existing extras format for older phones, but is a separate choice.
  const filters = createMemo(() => props.songs.filters.filter((candidate) => candidate.id !== "pool"));
  const active = () => filters().filter((candidate) => candidate.value !== null);
  const setFilter = (id: string, value: string | null) =>
    void remote.act({ type: "songs.filter", surface: surface(), filter: id, value });
  const labelOf = (options: { value: string; label: string }[], value: string | null | undefined) =>
    options.find((option) => option.value === value)?.label ?? value ?? "";
  const close = () => setSheet(null);

  return (
    <div class="flex flex-col gap-3">
      {/* Same size with or without a song, so nothing below moves while searching. */}
      <div class="flex h-15 items-center gap-3 rounded-[14px] bg-white/7 p-2">
        <Show
          when={props.songs.song}
          fallback={
            <>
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
            </>
          }
        >
          {(song) => (
            <>
              <SongCover hash={song().hash} client={client()} class="size-11 rounded-[8px]" />
              <span class="flex min-w-0 grow flex-col">
                <span class="truncate font-bold">{song().title}</span>
                <span class="truncate text-sm text-white/60">{song().artist}</span>
              </span>
              <div class="flex shrink-0 gap-1.5 empty:hidden">
                <Show when={props.songs.favorite !== undefined}>
                  <SongButton
                    label={t(props.songs.favorite ? "remote.songs.unfavorite" : "remote.songs.favorite")}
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
                  </SongButton>
                </Show>
                <Show when={props.songs.queued !== undefined}>
                  <SongButton
                    disabled={props.songs.queued}
                    label={props.songs.queued ? t("queue.queued") : t("queue.addSong", { title: song().title })}
                    onClick={() => void remote.act({ type: "songs.queue", surface: surface(), hash: song().hash })}
                  >
                    <Show when={props.songs.queued} fallback={<IconListPlus />}>
                      <IconCheck class="text-green-300" />
                    </Show>
                  </SongButton>
                </Show>
                <Show when={props.songs.options}>
                  <SongButton
                    label={t("remote.songs.options")}
                    onClick={() => void remote.act({ type: "songs.options", surface: surface(), hash: song().hash })}
                  >
                    <IconOptions class="text-2xl" />
                  </SongButton>
                </Show>
              </div>
            </>
          )}
        </Show>
      </div>

      <Show when={props.text}>
        {(text) => (
          <TextExtraField
            text={text()}
            search
            trailing={
              // Older games don't say which field the search looks in.
              <Show when={props.songs.scopes?.length}>
                <button
                  type="button"
                  aria-label={t("remote.songs.searchIn")}
                  class="flex h-9 max-w-[45%] shrink-0 cursor-pointer items-center gap-1 rounded-[9px] bg-white/10 px-2.5 text-sm font-bold transition-colors hover:bg-white/15"
                  onClick={() => setSheet("scope")}
                >
                  <span class="truncate">{labelOf(props.songs.scopes ?? [], props.songs.scope)}</span>
                </button>
              </Show>
            }
          />
        )}
      </Show>

      <Show when={pool()}>
        {(library) => (
          <Dropdown
            icon={<IconBooks />}
            label={library().label}
            value={labelOf(library().options, library().value)}
            onClick={() => setSheet("library")}
          />
        )}
      </Show>
      <div class="grid grid-cols-2 gap-2">
        <Dropdown
          icon={<IconSortAscending />}
          label={t("remote.songs.sort")}
          value={labelOf(props.songs.sorts, props.songs.sort)}
          onClick={() => setSheet("sort")}
        />
        <Show when={filters().length > 0}>
          <Dropdown
            icon={<IconSliders />}
            label={t("remote.songs.filters")}
            value={
              active().length > 0
                ? active()
                    .map((item) => labelOf(item.options, item.value))
                    .join(", ")
                : t("remote.songs.any")
            }
            badge={active().length}
            onClick={() => setSheet("filters")}
          />
        </Show>
      </div>

      <Show when={active().length > 0}>
        <div class="flex flex-wrap gap-2">
          <For each={active()}>
            {(item) => (
              <Chip active onClick={() => setFilter(item.id, null)}>
                {labelOf(item.options, item.value)}
                <IconX class="text-sm opacity-70" />
              </Chip>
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
      <Show when={sheet() === "library" && pool()}>
        {(library) => (
          <OptionSheet
            title={library().label}
            options={library().options}
            value={library().value ?? undefined}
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

function SongButton(props: { label: string; disabled?: boolean; onClick: () => void; children: JSX.Element }) {
  return (
    <button
      type="button"
      class="grid size-11 cursor-pointer place-items-center rounded-lg bg-white/10 text-xl disabled:cursor-default max-[360px]:w-10"
      aria-label={props.label}
      disabled={props.disabled}
      onClick={() => props.onClick()}
    >
      {props.children}
    </button>
  );
}

/** A setting with its current value; tapping opens a sheet to change it (no chevron: it's not an inline list). */
function Dropdown(props: { icon: JSX.Element; label: string; value: string; badge?: number; onClick: () => void }) {
  return (
    <button
      type="button"
      class="flex h-14 min-w-0 cursor-pointer items-center gap-2.5 rounded-[12px] bg-white/8 px-3 text-start transition-colors hover:bg-white/12"
      onClick={() => props.onClick()}
    >
      <span class="shrink-0 text-lg text-white/60">{props.icon}</span>
      <span class="flex min-w-0 grow flex-col leading-tight">
        <span class="text-[11px] font-bold tracking-[0.1em] text-white/45 uppercase">{props.label}</span>
        <span class="truncate font-bold">{props.value}</span>
      </span>
      <Show when={props.badge}>
        <span class="flex size-5 shrink-0 items-center justify-center rounded-full bg-white text-xs text-slate-900">
          {props.badge}
        </span>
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

/** Every filter in one sheet, each as a row of options: a tap applies it on the TV. */
function FilterSheet(props: {
  filters: SongsExtra["filters"];
  onClose: () => void;
  onFilter: (id: string, value: string | null) => void;
}) {
  const anyActive = () => props.filters.some((item) => item.value !== null);

  return (
    <Dialog open onOpenChange={(open) => !open && props.onClose()} title={t("remote.songs.filters")}>
      <div class="flex flex-col gap-5">
        <For each={props.filters}>
          {(item) => (
            <Section label={item.label}>
              <Chip active={item.value === null} onClick={() => props.onFilter(item.id, null)}>
                {t("remote.songs.any")}
              </Chip>
              <For each={item.options}>
                {(option) => (
                  <Chip active={item.value === option.value} onClick={() => props.onFilter(item.id, option.value)}>
                    {option.label}
                  </Chip>
                )}
              </For>
            </Section>
          )}
        </For>
        <Show when={anyActive()}>
          <button
            type="button"
            class="flex h-12 shrink-0 cursor-pointer items-center justify-center rounded-[12px] bg-white/8 font-bold text-red-300 transition-colors hover:bg-white/12"
            onClick={() => {
              for (const item of props.filters) if (item.value !== null) props.onFilter(item.id, null);
            }}
          >
            {t("remote.songs.clearFilters")}
          </button>
        </Show>
      </div>
    </Dialog>
  );
}

/** A heading with its options in one row; long lists (genres) scroll sideways. */
function Section(props: { label: string; children: JSX.Element }) {
  return (
    <section class="flex flex-col gap-2">
      <h3 class="text-xs font-bold tracking-[0.12em] text-white/50 uppercase">{props.label}</h3>
      <Row>{props.children}</Row>
    </section>
  );
}

/** Options in one row to swipe on phones; wrapped where a mouse can't scroll sideways. */
function Row(props: { children: JSX.Element }) {
  return (
    <div class="-mx-6 flex [scrollbar-width:none] gap-2 overflow-x-auto px-6 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
      {props.children}
    </div>
  );
}

function Chip(props: { active?: boolean; onClick: () => void; children: JSX.Element }) {
  return (
    <button
      type="button"
      class={cn(
        "flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-[10px] px-3 text-sm font-bold transition-colors",
        { "bg-white text-slate-900": props.active, "bg-white/8 hover:bg-white/12": !props.active },
      )}
      onClick={() => props.onClick()}
    >
      {props.children}
    </button>
  );
}
