import { type ComponentProps, createMemo, createSignal, For, Show, untrack } from "solid-js";
import IconCheck from "~icons/ph/check-circle-fill";
import IconPlus from "~icons/ph/plus-circle-bold";
import IconF3 from "~icons/sing/f3-key";
import IconF6 from "~icons/sing/f6-key";
import IconF7 from "~icons/sing/f7-key";
import IconLB from "~icons/sing/gamepad-lb";
import IconRB from "~icons/sing/gamepad-rb";
import IconX from "~icons/sing/gamepad-x";

import KeyHints from "~/components/key-hints";
import Layout from "~/components/layout";
import SamplePlayer from "~/components/sample-player";
import SongPlayer from "~/components/song-player";
import TitleBar from "~/components/title-bar";
import ChipButton from "~/components/ui/chip-button";
import KeyGlyph from "~/components/ui/key-glyph";
import { createListNavigation } from "~/hooks/list-navigation";
import { keyMode, topLayer, useNavigation } from "~/hooks/navigation";
import { createPreviewSlots } from "~/hooks/preview-slots";
import { cn } from "~/lib/cn";
import { t } from "~/lib/i18n";
import { type LibraryEntry, type Playlist, songKey, type SongRef } from "~/lib/library/types";
import { popup } from "~/lib/popup";
import { playSound } from "~/lib/sound";
import { collectionsStore, keyOf } from "~/stores/collections";
import { libraryStore } from "~/stores/library";
import { settingsStore } from "~/stores/settings";

import { PlaylistDeck } from "./art";
import { TextField } from "./dialog";
import { songCount } from "./picker";
import { Cover, Rows, SongLabel } from "./rows";

const availableSources = ["mixed", "local", "usdb"] as const;

export function addSongs(playlist: Playlist) {
  const layer = topLayer() + 1;
  void popup.show({ render: (resolve) => <SongSearch layer={layer} playlist={playlist} back={() => resolve(null)} /> });
}

export function usdbNotice() {
  switch (libraryStore.status()) {
    case "offline":
      return t("playlists.offline");
    case "disabled":
    case "signed-out":
      return t("playlists.signIn");
    case "error":
      return t("playlists.connectionError");
    case "loading":
      return t("playlists.loading");
    default:
      return undefined;
  }
}

type SearchProps = { layer: number; back: () => void } & (
  | { playlist: Playlist; original?: never; select?: never }
  | { playlist?: never; original: SongRef; select: (entry: LibraryEntry) => void }
);

/**
 * Changes to a playlist save right away: A adds the focused song, or removes it when it's already in.
 * With `original`, it finds a replacement for that song instead.
 */
export function SongSearch(props: SearchProps) {
  const sources = () => (libraryStore.configured() ? availableSources : (["local"] as const));
  const [pool, setPool] = createSignal<(typeof availableSources)[number]>(() =>
    props.original ? "usdb" : libraryStore.configured() ? "mixed" : "local",
  );
  const [query, setQuery] = createSignal(() =>
    props.original ? `${props.original.artist} ${props.original.title}` : "",
  );
  const [editing, setEditing] = createSignal(false);
  const playlistId = untrack(() => props.playlist?.id);
  const playlist = createMemo(() => (playlistId ? collectionsStore.playlist(playlistId) : undefined));
  const members = createMemo(() => new Set(playlist()?.songs.map(keyOf)));
  const results = createMemo(() => {
    const entries = libraryStore.search(pool(), query());
    const original = props.original;
    if (!original) return entries;
    const key = songKey(original);
    return entries.filter((entry) => entry.key !== key && libraryStore.playable(entry));
  });

  const selectable = (entry: LibraryEntry) =>
    libraryStore.playable(entry) || (!props.select && members().has(entry.key));
  const toggle = (entry: LibraryEntry) => {
    setEditing(false);
    if (!selectable(entry)) return;
    if (props.select) {
      props.select(entry);
      playSound("confirm");
    } else if (members().has(entry.key)) {
      const list = playlist();
      const index = list?.songs.findIndex((ref) => keyOf(ref) === entry.key) ?? -1;
      if (list && index >= 0) collectionsStore.removeAt(list.id, index);
      playSound("select");
    } else if (playlistId) {
      collectionsStore.add(playlistId, [entry.ref]);
      playSound("confirm");
    }
  };
  const list = createListNavigation({
    get count() {
      return results().length;
    },
    get layer() {
      return props.layer;
    },
    get enabled() {
      return !editing();
    },
    actions: (position) => {
      const entry = results()[position];
      return { confirm: entry && selectable(entry) ? { up: () => toggle(entry) } : null };
    },
  });
  const changeSource = (source: (typeof availableSources)[number]) => {
    list.set(0);
    setPool(source);
  };
  const step = (delta: number) =>
    changeSource(sources()[(sources().indexOf(pool() as never) + delta + sources().length) % sources().length]!);
  const finishEdit = () => setEditing(false);
  const search = () => setEditing((value) => !value);
  const openSearch = () => setEditing(true);
  // Like the song select, Back first clears a search. Finding a replacement starts from the song's own name,
  // so there Back leaves right away.
  const clearable = () => !props.original && !!query().trim();
  const clearSearch = () => {
    setQuery("");
    list.set(0);
    playSound("confirm");
  };
  const back = () => (editing() ? finishEdit() : clearable() ? clearSearch() : props.back());
  const virtualKeyboard = () => editing() && keyMode() === "gamepad";
  const focused = () => (editing() ? undefined : results()[list.position()]);
  const confirmLabel = createMemo(() => {
    if (editing()) return t(virtualKeyboard() ? "sing.typeKey" : "virtualKeyboard.done");
    const entry = focused();
    if (!entry || !selectable(entry)) return undefined;
    if (props.select) return t("playlists.select");
    return t(members().has(entry.key) ? "common.remove" : "playlists.add");
  });
  const hints = () => {
    const keys: ComponentProps<typeof KeyHints>["hints"] = ["back"];
    if (virtualKeyboard() || (!editing() && results().length > 1)) keys.push("navigate");
    if (confirmLabel()) keys.push("confirm");
    return keys;
  };
  const switchable = () => !!props.playlist && sources().length > 1;
  useNavigation(() => ({
    layer: props.layer,
    actions: {
      search,
      ...(!editing() && { "song-search": openSearch }),
      back,
      ...(editing() && { confirm: { up: finishEdit }, down: finishEdit }),
      ...(switchable() &&
        !editing() && {
          "filter-left": () => step(-1),
          "filter-right": () => step(1),
        }),
    },
  }));
  const notice = () => pool() !== "local" && usdbNotice();
  // Resting on a song plays it, like the song select.
  const previews = createPreviewSlots(
    () => focused() ?? null,
    (item) => item.local?.hash ?? `${item.key}:${item.online?.sampleUrl}`,
  );
  return (
    <Layout
      intent="secondary"
      mode="sing"
      background={
        <For each={previews}>
          {(preview) => (
            <div
              class="absolute inset-0 transition-opacity duration-500"
              style={{ opacity: preview.playing() ? 1 : 0 }}
            >
              <Show when={preview.item()?.local}>
                {(song) => (
                  <SongPlayer
                    mode="preview"
                    volume={settingsStore.getVolume("preview")}
                    class="h-full w-full opacity-30"
                    playing={preview.playing()}
                    song={song()}
                  />
                )}
              </Show>
              <Show when={preview.item()?.online}>
                <SamplePlayer
                  url={libraryStore.sampleUrl(preview.item())}
                  volume={settingsStore.getVolume("preview")}
                  playing={preview.playing()}
                />
              </Show>
            </div>
          )}
        </For>
      }
      header={
        <div class="flex items-center justify-between">
          <TitleBar title={t(props.playlist ? "playlists.addSongs" : "playlists.find")} onBack={back} />
          <Show when={switchable()}>
            <div class="flex items-center gap-3 text-xl font-bold">
              <Show when={!virtualKeyboard()}>
                <KeyGlyph keyboard={IconF6} gamepad={IconLB} />
              </Show>
              <For each={sources()}>
                {(source) => (
                  <button
                    type="button"
                    class={cn(
                      "cursor-pointer rounded-xl px-5 py-3 hover:bg-white/15",
                      pool() === source ? "gradient-sing bg-linear-to-r" : "bg-black/20",
                    )}
                    onClick={() => changeSource(source)}
                  >
                    {libraryStore.poolLabel(source)}
                  </button>
                )}
              </For>
              <Show when={!virtualKeyboard()}>
                <KeyGlyph keyboard={IconF7} gamepad={IconRB} />
              </Show>
            </div>
          </Show>
        </div>
      }
      footer={
        <div class="flex items-center justify-between">
          <KeyHints
            hints={hints()}
            confirmLabel={confirmLabel()}
            backLabel={
              !editing() && clearable()
                ? t("sing.clearSearch")
                : virtualKeyboard() || props.playlist
                  ? t("virtualKeyboard.done")
                  : undefined
            }
          />
        </div>
      }
    >
      <div class="grid min-h-0 grow grid-cols-[minmax(0,1fr)_30cqw] gap-12">
        <div class="flex min-h-0 min-w-0 flex-col gap-3">
          <div class="flex items-center gap-3">
            <div class="grow">
              <TextField
                layer={props.layer}
                label={t("playlists.search")}
                value={query()}
                maxLength={256}
                active={editing()}
                onEdit={() => setEditing(true)}
                onDone={finishEdit}
                onChange={(value) => {
                  setQuery(value);
                  list.set(0);
                }}
              />
            </div>
            <ChipButton onClick={search} hint={!editing() && <KeyGlyph keyboard={IconF3} gamepad={IconX} />}>
              {t("sing.search")}
            </ChipButton>
          </div>
          <Show when={notice()}>
            <p class="font-bold text-yellow-300">{notice()}</p>
          </Show>
          <Show
            when={results().length}
            fallback={
              <Show when={pool() !== "usdb" || !notice()}>
                <p class="mt-4 text-xl font-bold text-white/75">{t("playlists.noMatches")}</p>
              </Show>
            }
          >
            <Rows
              items={results()}
              selected={editing() ? -1 : list.position()}
              hover={(index) => {
                if (!editing()) list.set(index);
              }}
            >
              {(entry) => {
                const inList = () => members().has(entry().key);
                return (
                  <button
                    type="button"
                    disabled={!selectable(entry())}
                    onClick={() => toggle(entry())}
                    class="flex h-full w-full cursor-pointer items-center gap-4 text-xl font-bold disabled:cursor-default disabled:opacity-60"
                  >
                    <SongLabel song={entry().ref} entry={entry()} />
                    <Show when={props.playlist}>
                      <Show
                        when={inList()}
                        fallback={
                          libraryStore.playable(entry()) ? (
                            <IconPlus class="shrink-0 text-3xl" />
                          ) : (
                            <span class="shrink-0 text-base">{t("playlists.unavailable")}</span>
                          )
                        }
                      >
                        <IconCheck class="shrink-0 text-3xl" />
                      </Show>
                    </Show>
                  </button>
                );
              }}
            </Rows>
          </Show>
        </div>
        <div class="flex min-h-0 flex-col items-center justify-center text-center">
          <Show when={playlist()}>
            {(list) => (
              <>
                <span class="text-lg font-bold text-white/70">{t("playlists.addingTo")}</span>
                {/* The newest song goes on top, so the stack grows as you add. */}
                <PlaylistDeck songs={list().songs.toReversed().slice(0, 3)} class="mt-3 w-[24cqw]" />
                <h2 class="mt-5 line-clamp-2 text-[3cqw] leading-tight font-black wrap-anywhere">{list().name}</h2>
                <p class="mt-1 text-xl font-bold text-white/75">{songCount(list().songs.length)}</p>
                <p class="mt-5 max-w-[24cqw] text-lg text-white/80">{t("playlists.addHint")}</p>
              </>
            )}
          </Show>
          <Show when={props.original}>
            {(song) => (
              <div class="flex flex-col items-start gap-5 text-left">
                <div class="size-42 overflow-hidden rounded-2xl">
                  <Cover song={song()} entry={libraryStore.resolve(song())} />
                </div>
                <div>
                  <h2 class="line-clamp-2 text-4xl font-black wrap-anywhere">{song().title}</h2>
                  <p class="truncate text-2xl font-bold text-white/75">{song().artist}</p>
                </div>
                <p class="text-xl text-white/85">{t("playlists.chooseVersion")}</p>
              </div>
            )}
          </Show>
        </div>
      </div>
    </Layout>
  );
}
