import {
  type LibrarySongs as LibrarySongList,
  PLAYLIST_NAME_MAX_LENGTH,
  type RequestMode,
  requestModeSchema,
} from "@tuneperfect/webrtc/contracts/game";
import { createMemo, createSignal, For, Show, useContext } from "solid-js";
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

import { OptionSheet } from "~/components/remote/extras";
import { Label, RequestButton } from "~/components/song-queue";
import Button from "~/components/ui/button";
import Dialog from "~/components/ui/dialog";
import DropdownMenu from "~/components/ui/dropdown-menu";
import Input from "~/components/ui/input";
import { t } from "~/lib/i18n";
import { LibraryContext } from "~/lib/library";
import { QueueContext } from "~/lib/queue";
import { notify } from "~/lib/toast";
import { follow } from "~/lib/webrtc/follow";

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
            class="grid size-11 shrink-0 cursor-pointer place-items-center rounded-xl text-xl text-white/75 hover:bg-white/8"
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
          <IconListPlus class="shrink-0" />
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

/** Favorites, recently played or a playlist, as the TV has it now. Small lists: no virtualizing. */
export function LibrarySongs(props: { source: string; query: string }) {
  const library = useContext(LibraryContext);
  const playlist = () => (props.source.startsWith("playlist:") ? props.source.slice(9) : undefined);
  const list = createMemo<LibrarySongList | null | undefined>(() => {
    const game = library.client();
    const source = props.source;
    return follow((signal) => game.library.songs({ source }, { signal }), {
      initial: undefined,
      retryMs: 3000,
      label: "Library songs",
    });
  });
  const songs = createMemo(() => {
    const all = list()?.songs ?? [];
    const query = props.query.trim().toLowerCase();
    if (!query) return all;
    return all.filter((song) => `${song.title} ${song.artist}`.toLowerCase().includes(query));
  });
  const queueAll = async (id: string) => {
    const result = await library.act({ type: "playlist.queue", playlist: id });
    if (result?.ok) notify({ intent: "success", message: t("library.queuedAll", { count: result.added ?? 0 }) });
  };
  const empty = () => {
    if (list()?.songs.length) return t("songs.noResults");
    if (props.source === "favorites") return t("library.emptyFavorites");
    if (props.source === "recent") return t("library.emptyRecent");
    return t("library.emptyPlaylist");
  };

  return (
    <div class="flex flex-col gap-1 pb-5">
      <Show when={library.full() && playlist() && list()?.songs.some((song) => song.available)}>
        <Button class="mb-2 h-11 text-sm" onClick={() => queueAll(playlist()!)}>
          <IconListPlus />
          {t("library.queueAll")}
        </Button>
      </Show>
      <Show
        when={list() !== undefined}
        fallback={<For each={[0, 1, 2, 3]}>{() => <div class="h-15 animate-pulse rounded-xl bg-white/6" />}</For>}
      >
        <For
          each={songs()}
          keyed={(song) => song.songId}
          fallback={
            <div class="flex flex-col items-center gap-2 py-12 text-center text-white/50">
              <IconMusicNotes class="text-4xl" />
              <p>{empty()}</p>
            </div>
          }
        >
          {(song) => (
            <div class="flex items-center gap-2 rounded-xl bg-white/6 p-2">
              <Label song={song()} detail={song().available ? undefined : t("queue.missing")} />
              <Show when={song().available}>
                <RequestButton songId={song().songId} title={song().title} />
              </Show>
              <SongActions songId={song().songId} title={song().title} artist={song().artist} playlist={playlist()} />
            </div>
          )}
        </For>
        <Show when={(list()?.count ?? 0) > (list()?.songs.length ?? 0)}>
          <p class="pt-2 text-sm text-white/60">{t("library.more")}</p>
        </Show>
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
        title={t(song() ? "library.saveTo" : "library.newPlaylist")}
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
                      onClick={() => void add(source().id.slice(9), source().name)}
                    >
                      <IconPlaylist class="shrink-0 text-white/60" />
                      <span class="min-w-0 grow truncate">{source().name}</span>
                      <span class="shrink-0 text-sm text-white/45 tabular-nums">{source().count}</span>
                    </button>
                  )}
                </For>
              </div>
              <h3 class="pt-1 text-sm font-bold text-white/60">{t("library.newPlaylist")}</h3>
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
    <Show when={library.state()?.full && library.state()}>
      {(state) => (
        <section class="flex flex-col gap-3 rounded-2xl bg-white/9 p-4">
          <div class="grid grid-cols-2 gap-2">
            <Button
              class="h-11 px-3 text-sm"
              intent="gradient"
              disabled={!state().canStart}
              onClick={() => start(false)}
            >
              <IconPlay />
              {t("library.startQueue")}
            </Button>
            <Button class="h-11 px-3 text-sm" disabled={!state().canMedley} onClick={() => start(true)}>
              {t("library.playMedley")}
            </Button>
          </div>
          <Show when={!state().canStart && !state().canMedley}>
            <p class="text-sm text-white/60">{t(queue?.state()?.count ? "library.startHint" : "library.queueEmpty")}</p>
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
              options={requestModeSchema.options.map((value: RequestMode) => ({
                value,
                label: t(`library.requests.${value}`),
              }))}
              value={mode()}
              onPick={(value) => void library.act({ type: "requests", mode: value as RequestMode })}
              onClose={() => setSheet(false)}
            />
          </Show>
        </section>
      )}
    </Show>
  );
}
