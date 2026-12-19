import { createMemo, For, onSettled, Show, untrack } from "solid-js";
import IconMore from "~icons/ph/dots-three-bold";
import IconImport from "~icons/ph/download-simple-bold";
import IconPlay from "~icons/ph/play-fill";
import IconPlus from "~icons/ph/plus-bold";
import IconF3 from "~icons/sing/f3-key";
import IconF4 from "~icons/sing/f4-key";
import IconF5 from "~icons/sing/f5-key";
import IconSelect from "~icons/sing/gamepad-select";
import IconStart from "~icons/sing/gamepad-start";
import IconX from "~icons/sing/gamepad-x";
import IconY from "~icons/sing/gamepad-y";
import IconTab from "~icons/sing/tab-key";

import KeyHints from "~/components/key-hints";
import Layout from "~/components/layout";
import TitleBar from "~/components/title-bar";
import ChipButton from "~/components/ui/chip-button";
import KeyGlyph from "~/components/ui/key-glyph";
import { createListNavigation } from "~/hooks/list-navigation";
import { cn } from "~/lib/cn";
import { t } from "~/lib/i18n";
import type { Playlist } from "~/lib/library/types";
import { collectionsStore } from "~/stores/collections";
import { libraryStore } from "~/stores/library";

import { PlaylistDeck, PlaylistMix } from "./art";
import { playlistSummary, songCount } from "./picker";
import { Rows } from "./rows";

type Entry = { playlist: Playlist } | { create: true };

/** Pick a playlist on the left. The right side only shows what's in it. */
export function PlaylistOverview(props: {
  initialId?: string;
  open: (id: string) => void;
  back: () => void;
  create: () => void;
  importFile: () => void;
  play: (playlist: Playlist) => void;
  options: (playlist: Playlist) => void;
}) {
  const entries = createMemo((): Entry[] => [
    ...collectionsStore.playlists().map((playlist) => ({ playlist })),
    { create: true as const },
  ]);
  const list = createListNavigation({
    get count() {
      return entries().length;
    },
    actions: (position) => {
      const entry = entries()[position];
      const playlist = entry && "playlist" in entry ? entry.playlist : undefined;
      return {
        back: props.back,
        search: props.create,
        "playlist-import": props.importFile,
        filter: playlist?.songs.length ? () => props.play(playlist) : null,
        menu: playlist ? () => props.options(playlist) : null,
      };
    },
    onActivate: (index) => activate(entries()[index]),
  });
  onSettled(() => {
    const index = untrack(() => collectionsStore.playlists().findIndex((list) => list.id === props.initialId));
    if (index > 0) list.set(index);
  });
  const activate = (entry?: Entry) => {
    if (!entry) return;
    if ("playlist" in entry) props.open(entry.playlist.id);
    else props.create();
  };
  const focused = createMemo(() => {
    const entry = entries()[list.position()];
    return entry && "playlist" in entry ? entry.playlist : undefined;
  });

  return (
    <Layout
      mode="sing"
      header={
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-4">
            <TitleBar title={t("playlists.title")} onBack={props.back} />
            <Show when={collectionsStore.playlists().length}>
              <span class="text-xl font-bold text-white/70">{collectionsStore.playlists().length}</span>
            </Show>
          </div>
          {/* Stays in place when "New playlist" is focused, so the header keeps its height. */}
          <div class={cn({ invisible: !focused() })} aria-hidden={focused() ? undefined : "true"} inert={!focused()}>
            <ChipButton
              icon={IconMore}
              onClick={() => {
                const playlist = focused();
                if (playlist) props.options(playlist);
              }}
              hint={<KeyGlyph keyboard={IconTab} gamepad={IconStart} />}
            >
              {t("playlists.options")}
            </ChipButton>
          </div>
        </div>
      }
      footer={
        <div class="flex items-center justify-between">
          <KeyHints
            hints={["back", "navigate", "confirm"]}
            confirmLabel={t(focused() ? "playlists.open" : "playlists.createPlaylist")}
          />
          <div class="flex items-center gap-3">
            <ChipButton icon={IconPlus} onClick={props.create} hint={<KeyGlyph keyboard={IconF3} gamepad={IconX} />}>
              {t("playlists.new")}
            </ChipButton>
            <ChipButton
              icon={IconImport}
              onClick={props.importFile}
              hint={<KeyGlyph keyboard={IconF5} gamepad={IconSelect} />}
            >
              {t("playlists.import")}
            </ChipButton>
            <Show when={focused()?.songs.length ? focused() : undefined}>
              {(playlist) => (
                <ChipButton
                  icon={IconPlay}
                  onClick={() => props.play(playlist())}
                  hint={<KeyGlyph keyboard={IconF4} gamepad={IconY} />}
                >
                  {t("playlists.play")}
                </ChipButton>
              )}
            </Show>
          </div>
        </div>
      }
    >
      <div class="grid min-h-0 grow grid-cols-[44cqw_minmax(0,1fr)] items-center gap-[6cqw]">
        <div class="flex max-h-full min-h-0 flex-col">
          <Rows items={entries()} selected={list.position()} hover={list.set}>
            {(entry, index) => (
              <button
                type="button"
                class="flex size-full min-w-0 cursor-pointer items-center gap-4 text-left"
                onClick={() => {
                  list.set(index());
                  activate(entry());
                }}
              >
                <Show
                  when={"playlist" in entry() && (entry() as { playlist: Playlist }).playlist}
                  fallback={
                    <>
                      <span class="grid aspect-square h-11/12 max-h-14 shrink-0 place-items-center text-3xl">
                        <IconPlus />
                      </span>
                      <span class="grow truncate text-xl font-black">{t("playlists.new")}</span>
                    </>
                  }
                >
                  {(playlist) => (
                    <>
                      <PlaylistMix songs={playlist().songs} class="h-11/12 max-h-14" />
                      <span class="grow truncate text-xl font-black">{playlist().name}</span>
                      <span class="shrink-0 text-base font-bold text-white/75">
                        {songCount(playlist().songs.length)}
                      </span>
                    </>
                  )}
                </Show>
              </button>
            )}
          </Rows>
        </div>
        <Show
          when={focused()}
          keyed
          fallback={
            <div class="flex flex-col items-center text-center">
              <PlaylistDeck songs={[]} class="w-[26cqw]" />
              <h2 class="mt-6 text-[3.4cqw] leading-tight font-black">{t("playlists.new")}</h2>
              <p class="mt-2 text-xl font-bold text-white/75">
                {collectionsStore.playlists().length ? t("playlists.newHint") : t("playlists.empty")}
              </p>
            </div>
          }
        >
          {(playlist) => (
            <div class="flex min-w-0 flex-col items-center text-center transition-[opacity,translate] duration-200 ease-out starting:translate-y-2 starting:opacity-0">
              <PlaylistDeck songs={playlist.songs} class="w-[26cqw]" />
              <h2 class="mt-6 line-clamp-2 text-[3.4cqw] leading-tight font-black wrap-anywhere">{playlist.name}</h2>
              <p class="mt-2 text-xl font-bold text-white/75">{playlistSummary(playlist)}</p>
              <Show when={playlist.songs.length}>
                <ol class="mt-5 w-full max-w-[34cqw] divide-y divide-white/15 text-left">
                  <For each={playlist.songs.slice(0, 3)}>
                    {(song, index) => {
                      const entry = () => libraryStore.resolve(song);
                      return (
                        <li class="flex items-center gap-3 py-2 text-lg font-bold">
                          <span class="w-6 shrink-0 text-white/60 tabular-nums">{index() + 1}</span>
                          <span class="min-w-0 truncate">{entry()?.title ?? song.title}</span>
                          <span class="ml-auto max-w-1/2 shrink-0 truncate text-base text-white/70">
                            {entry()?.artist ?? song.artist}
                          </span>
                        </li>
                      );
                    }}
                  </For>
                </ol>
              </Show>
            </div>
          )}
        </Show>
      </div>
    </Layout>
  );
}
