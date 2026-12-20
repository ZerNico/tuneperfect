import { useQueryClient } from "@tanstack/solid-query";
import { PLAYLIST_NAME_MAX_LENGTH, playlistIdOf, requestModeSchema } from "@tuneperfect/webrtc/contracts/game";
import { createEffect, createSignal, For, Show, useContext } from "solid-js";
import IconCaret from "~icons/ph/caret-down-bold";
import IconOptions from "~icons/ph/dots-three-bold";
import IconHeart from "~icons/ph/heart-bold";
import IconHeartFill from "~icons/ph/heart-fill";
import IconListPlus from "~icons/ph/list-plus-bold";
import IconMusicNotes from "~icons/ph/music-notes-fill";
import IconPlay from "~icons/ph/play-fill";
import IconPlaylist from "~icons/ph/playlist-bold";
import IconPlus from "~icons/ph/plus-bold";
import IconRemove from "~icons/ph/x-bold";

import { LoadError } from "~/components/query-boundary";
import { OptionSheet } from "~/components/remote/extras";
import { Label, RequestButton } from "~/components/song-queue";
import Button from "~/components/ui/button";
import Dialog from "~/components/ui/dialog";
import DropdownMenu from "~/components/ui/dropdown-menu";
import EmptyState from "~/components/ui/empty-state";
import { iconButtonVariants } from "~/components/ui/icon-button";
import Input from "~/components/ui/input";
import RowPlaceholders from "~/components/ui/row-placeholders";
import SectionHeading from "~/components/ui/section-heading";
import { useGameClient } from "~/contexts/game-client";
import { t } from "~/lib/i18n";
import { LibraryContext } from "~/lib/library";
import { createLibraryPages, type LibrarySearch } from "~/lib/library-pages";
import { QueueContext } from "~/lib/queue";
import { notify } from "~/lib/toast";

/** A song's favorite and playlist options, for phones with full control. */
export function SongActions(props: { songId: string; title: string; artist: string; playlist?: string }) {
  const library = useContext(LibraryContext);
  const favorite = () => library.favorites().has(props.songId);
  return (
    <Show when={library.full()}>
      <DropdownMenu
        trigger={
          <DropdownMenu.Trigger
            aria-label={t("library.songOptions", { title: props.title })}
            class={iconButtonVariants({ intent: "ghost" })}
          >
            <IconOptions />
          </DropdownMenu.Trigger>
        }
      >
        <div class="px-3 pt-1 pb-2 in-data-[presentation=popover]:hidden">
          <p class="truncate font-bold">{props.title}</p>
          <p class="truncate text-sm text-white/60">{props.artist}</p>
        </div>
        <DropdownMenu.Item
          onSelect={() => library.act({ type: "favorite", songId: props.songId, favorite: !favorite() })}
        >
          <Show when={favorite()} fallback={<IconHeart class="shrink-0" />}>
            <IconHeartFill class="shrink-0 text-red-400" />
          </Show>
          {t(favorite() ? "library.unfavorite" : "library.favorite")}
        </DropdownMenu.Item>
        <DropdownMenu.Item onSelect={() => library.pick({ songId: props.songId, title: props.title })}>
          <IconPlaylist class="shrink-0" />
          {t("library.addToPlaylist")}
        </DropdownMenu.Item>
        <Show when={props.playlist}>
          {(playlist) => (
            <DropdownMenu.Item
              onSelect={() => library.act({ type: "playlist.remove", playlist: playlist(), songId: props.songId })}
            >
              <IconRemove class="shrink-0" />
              {t("library.removeFromPlaylist")}
            </DropdownMenu.Item>
          )}
        </Show>
      </DropdownMenu>
    </Show>
  );
}

/** What a source says when it has no songs at all. */
const emptyKey = (source: string) =>
  source === "usdb"
    ? "songs.usdbEmpty"
    : source === "favorites"
      ? "library.emptyFavorites"
      : source === "recent"
        ? "library.emptyRecent"
        : playlistIdOf(source) !== undefined
          ? "library.emptyPlaylist"
          : "songs.noSongs";

/** What a source's first page says besides its songs: how it's sorted, the sorts and filters it offers. */
/** Search on the TV, keeping the previous rows dimmed while the new search loads. */
export function PagedSongs(props: LibrarySearch) {
  const library = useContext(LibraryContext);
  const pages = createLibraryPages(useQueryClient(), useGameClient(), props);
  const playlist = () => playlistIdOf(props.source);
  const [near, setNear] = createSignal(false);
  const [sentinel, setSentinel] = createSignal<HTMLDivElement>();

  const queueAll = async (id: string) => {
    const result = await library.act({ type: "playlist.queue", playlist: id });
    if (result?.ok) notify({ intent: "success", message: t("library.queuedAll", { count: result.added ?? 0 }) });
  };

  // Close to the end of the list (or the whole list fits on screen): the next page.
  createEffect(
    () => sentinel(),
    (element) => {
      if (!element) return;
      const observer = new IntersectionObserver(([entry]) => setNear(!!entry?.isIntersecting), {
        rootMargin: "0px 0px 800px 0px",
      });
      observer.observe(element);
      return () => {
        observer.disconnect();
        setNear(false);
      };
    },
  );
  createEffect(
    () => near() && pages.more() && !pages.fetching() && !pages.failed(),
    (next) => {
      if (next) void pages.next();
    },
  );

  return (
    <div
      class={["flex flex-col gap-1 pb-5 transition-opacity", { "opacity-60": pages.stale() }]}
      aria-busy={pages.stale() ? "true" : undefined}
    >
      <Show
        when={pages.list()}
        fallback={
          <Show when={pages.failed()} fallback={<RowPlaceholders count={4} />}>
            <LoadError
              message={t(props.source === "usdb" ? "songs.usdbFailed" : "songs.loadFailed")}
              onRetry={() => void pages.retry()}
            />
          </Show>
        }
      >
        {(page) => (
          <>
            <Show when={library.full() && playlist() && page().songs.some((song) => song.available)}>
              <Button size="compact" class="mb-2" onClick={() => queueAll(playlist()!)}>
                <IconListPlus />
                {t("library.queueAll")}
              </Button>
            </Show>
            <For
              each={page().songs}
              keyed={(song) => song.songId}
              fallback={
                <EmptyState
                  icon={<IconMusicNotes />}
                  title={t(
                    pages.query()
                      ? "songs.noResults"
                      : Object.keys(props.filters).length
                        ? "songs.noFilterResults"
                        : emptyKey(props.source),
                  )}
                />
              }
            >
              {(song) => (
                <div class="flex min-h-16 items-center gap-3 rounded-[12px] bg-white/6 p-2">
                  <Label song={song()} detail={song().available ? undefined : t("queue.missing")} />
                  <Show when={song().available}>
                    <RequestButton songId={song().songId} title={song().title} />
                  </Show>
                  <SongActions
                    songId={song().songId}
                    title={song().title}
                    artist={song().artist}
                    playlist={playlist()}
                  />
                </div>
              )}
            </For>
            <Show when={pages.more()}>
              <div ref={setSentinel} class="flex flex-col gap-1">
                <Show when={pages.failed()} fallback={<RowPlaceholders count={2} />}>
                  <Button size="compact" class="mt-2" onClick={() => void pages.next()}>
                    {t("error.retry")}
                  </Button>
                </Show>
              </div>
            </Show>
          </>
        )}
      </Show>
    </div>
  );
}

/** Save a song to a playlist, or create one (with the song, if there is one). Opened through `library.pick`. */
export function PlaylistSheet() {
  const library = useContext(LibraryContext);
  const [name, setName] = createSignal("");
  const [error, setError] = createSignal(false);
  const song = () => library.picking();
  const close = () => {
    library.closePicker();
    setName("");
    setError(false);
  };
  const add = async (playlist: string, label: string) => {
    const picked = song();
    if (!picked) return;
    close();
    const result = await library.act({ type: "playlist.add", playlist, songId: picked.songId });
    if (result?.ok) notify({ intent: "success", message: t("library.added", { name: label }) });
  };
  const create = async () => {
    const value = name().trim();
    if (!library.validName(value)) {
      setError(true);
      return;
    }
    const picked = song();
    close();
    const result = await library.act({ type: "playlist.create", name: value, songId: picked?.songId });
    if (result?.ok) notify({ intent: "success", message: t("library.created", { name: value }) });
  };
  return (
    <Show when={song() !== undefined}>
      <Dialog
        open
        onOpenChange={(open) => !open && close()}
        title={t(song() ? "library.addToPlaylist" : "library.newPlaylist")}
      >
        <Show when={song()}>
          {(picked) => (
            <>
              <Dialog.Description>{picked().title}</Dialog.Description>
              <div class="-mx-2 flex flex-col gap-1">
                <For each={library.playlists()} keyed={(source) => source.id}>
                  {(source) => (
                    <button
                      type="button"
                      class="flex min-h-12 shrink-0 cursor-pointer items-center gap-3 rounded-[12px] px-3 text-start font-bold transition-colors hover:bg-white/8"
                      onClick={() => {
                        const playlist = playlistIdOf(source().id);
                        if (playlist) void add(playlist, source().name);
                      }}
                    >
                      <IconPlaylist class="shrink-0 text-white/60" />
                      <span class="min-w-0 grow truncate">{source().name}</span>
                      <span class="shrink-0 text-sm text-white/45 tabular-nums">{source().count}</span>
                    </button>
                  )}
                </For>
              </div>
              <SectionHeading level={3} class="pt-1">
                {t("library.newPlaylist")}
              </SectionHeading>
            </>
          )}
        </Show>
        <form
          class="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void create();
          }}
        >
          <Input
            name="playlist-name"
            label={t("library.playlistName")}
            value={name()}
            maxLength={PLAYLIST_NAME_MAX_LENGTH}
            autocomplete="off"
            errorMessage={error() ? t("library.invalidName") : undefined}
            onInput={(event) => {
              setName(event.currentTarget.value);
              setError(false);
            }}
          />
          <Button type="submit" intent="gradient">
            <IconPlus />
            {t(song() ? "library.createAndAdd" : "library.create")}
          </Button>
        </form>
      </Dialog>
    </Show>
  );
}

/** Up next for phones with full control: start the queue as the TV would, and who may add songs. */
export function QueueControls() {
  const library = useContext(LibraryContext);
  const queue = useContext(QueueContext);
  const [sheet, setSheet] = createSignal(false);
  const mode = () => library.state()?.requestMode;
  const start = (medley: boolean) => library.act({ type: "queue.start", medley });
  return (
    <Show when={library.full() && library.state()}>
      {(state) => (
        <section class="flex flex-col gap-3 rounded-[16px] bg-white/9 p-4">
          <div class="grid grid-cols-2 gap-2">
            <Button
              size="compact"
              class="px-3"
              intent="gradient"
              disabled={!state().canStart}
              onClick={() => start(false)}
            >
              <IconPlay />
              {t("library.startQueue")}
            </Button>
            <Button size="compact" class="px-3" disabled={!state().canMedley} onClick={() => start(true)}>
              {t("library.playMedley")}
            </Button>
          </div>
          <Show when={!state().canStart && !state().canMedley}>
            <p class="text-sm text-white/60">{t(queue.state()?.count ? "library.startHint" : "library.queueEmpty")}</p>
          </Show>
          <Show when={mode()}>
            {(current) => (
              <button
                type="button"
                class="flex h-14 min-w-0 cursor-pointer items-center gap-2.5 rounded-[12px] bg-white/8 px-3 text-start transition-colors hover:bg-white/12"
                onClick={() => setSheet(true)}
              >
                <span class="flex min-w-0 grow flex-col leading-tight">
                  <span class="text-[11px] font-bold tracking-[0.1em] text-white/45 uppercase">
                    {t("library.requests.title")}
                  </span>
                  <span class="truncate font-bold">{t(`library.requests.${current()}`)}</span>
                </span>
                <IconCaret class="shrink-0 text-white/60" />
              </button>
            )}
          </Show>
          <Show when={sheet()}>
            <OptionSheet
              title={t("library.requests.title")}
              options={requestModeSchema.options.map((value) => ({ value, label: t(`library.requests.${value}`) }))}
              value={mode()}
              onPick={(value) => void library.act({ type: "requests", mode: value })}
              onClose={() => setSheet(false)}
            />
          </Show>
        </section>
      )}
    </Show>
  );
}
