import { Dynamic, type JSX } from "@solidjs/web";
import { playlistIdOf } from "@tuneperfect/webrtc/contracts/game";
import { createEffect, createMemo, createSignal, For, onSettled, Show, untrack } from "solid-js";
import IconOpen from "~icons/ph/caret-right-bold";
import IconCheck from "~icons/ph/check-bold";
import IconSource from "~icons/ph/playlist-fill";
import IconWarning from "~icons/ph/warning-fill";

import KeyHints from "~/components/key-hints";
import LoadingPanel from "~/components/loading-panel";
import type { MenuItem } from "~/components/menu";
import { PlaylistDeck, PlaylistMix } from "~/components/playlists/art";
import { songCount } from "~/components/playlists/picker";
import { Cover } from "~/components/playlists/rows";
import { poolIcon } from "~/components/song-select/library-popup";
import Button from "~/components/ui/button";
import { createListNavigation } from "~/hooks/list-navigation";
import { useNavigation } from "~/hooks/navigation";
import { cn } from "~/lib/cn";
import { formatNumber, t } from "~/lib/i18n";
import { reference } from "~/lib/library/catalog";
import type { SongPool, SongRef } from "~/lib/library/types";
import { drawPartySongs, type PartyPool, partyCandidates } from "~/lib/party/song-pool";
import { playSound } from "~/lib/sound";
import { notify } from "~/lib/toast";
import { collectionsStore } from "~/stores/collections";
import { libraryStore } from "~/stores/library";

/** A local-only playlist or favorites list should never wait for the USDB catalog. */
function includesUsdb(source: SongPool) {
  if (source === "favorites") return collectionsStore.favorites().some((ref) => ref.source === "usdb");
  const playlist = playlistIdOf(source);
  if (playlist !== undefined) return collectionsStore.playlist(playlist)?.songs.some((ref) => ref.source === "usdb");
  return source === "usdb" || source === "mixed";
}

/** Nothing to draw from: a playlist says so itself, the rest may still be waiting for USDB. */
const emptyMessage = (source: SongPool) =>
  t(playlistIdOf(source) !== undefined ? "songPool.emptyPlaylist" : "songPool.empty");

/**
 * A draft source belongs to the settings screen, not to the browser or a resumable game. "Songs from" opens a list
 * of every source in place of the settings. Moving through it previews that source's songs, A takes it, B keeps
 * the old one.
 */
export function usePartySource(initial?: SongPool, cells?: () => number) {
  const options = createMemo(() =>
    libraryStore
      .pools()
      .map((pool) => pool.id)
      .filter((id) => id !== "recent"),
  );
  const [source, setSource] = createSignal<SongPool>(
    untrack(() => {
      if (initial && options().some((id) => id === initial)) return initial;
      return options().includes("usdb") && !libraryStore.entries("local").length ? "usdb" : "local";
    }),
  );
  const [picking, setPicking] = createSignal(false);
  // The source the picker is on, previewed before it's taken. The picker hands over its live position (no copy a
  // flush behind). Cleared while it goes away, hence `ownedWrite`.
  const [peek, setPeek] = createSignal<{ read: () => SongPool | undefined } | undefined>(undefined, {
    ownedWrite: true,
  });
  const shown = () => (picking() && peek()?.read()) || source();
  createEffect(
    () => includesUsdb(shown()),
    (online) => {
      if (online) void untrack(libraryStore.warm);
    },
  );
  const candidates = createMemo(() => partyCandidates(libraryStore.entries(shown()), libraryStore.playable));
  const total = () => candidates().local.length + candidates().online.length;
  /** The first songs a game would draw from, for the artwork. */
  const songs = createMemo(() =>
    [...candidates().local.map(reference), ...candidates().online.map((entry) => entry.ref)].slice(0, 25),
  );
  const summary = () => {
    const { local, online } = candidates();
    if (!total() && includesUsdb(shown())) {
      const status = libraryStore.status();
      if (status === "loading") return t("library.loading");
      if (status === "offline") return t("library.offline");
      if (status === "signed-out" || status === "disabled") return t("library.signedOut");
      if (status === "error") return t("playlists.connectionError");
    }
    if (!total()) return emptyMessage(shown());
    return t("songPool.candidates", { local: formatNumber(local.length), online: formatNumber(online.length) });
  };
  const repeats = () => total() > 0 && total() < (cells?.() ?? 0);

  // A memo owned by the screen: the row's JSX is created once, inside a reactive owner.
  const items = createMemo((): MenuItem[] => [
    {
      type: "button",
      label: (
        <span class="flex w-full min-w-0 items-center justify-between gap-4 px-2">
          <span class="flex items-center gap-3">
            <IconSource class="shrink-0" />
            {t("songPool.from")}
          </span>
          <span class="flex min-w-0 items-center gap-2">
            <span class="truncate">{libraryStore.poolLabel(source())}</span>
            <IconOpen class="shrink-0" />
          </span>
        </span>
      ),
      action: () => setPicking(true),
    },
  ]);

  /** The chosen (or previewed) source's songs: a fanned stack, or a board of `board` × `board` covers. */
  const Preview = (props: { board?: number }) => (
    <div class="flex min-w-0 flex-col items-center text-center">
      <Show when={props.board} fallback={<PlaylistDeck songs={songs()} class="w-[26cqw]" />}>
        {(size) => <BoardPreview size={size()} songs={songs()} />}
      </Show>
      <h2 class="mt-6 line-clamp-2 text-[3cqw] leading-tight font-black wrap-anywhere">
        {libraryStore.poolLabel(shown())}
      </h2>
      <p class="mt-2 text-lg font-bold text-white/75">{summary()}</p>
      <Show when={repeats()}>
        <p class="mt-2 flex items-center gap-2 text-lg font-bold text-yellow-300">
          <IconWarning class="shrink-0" />
          {t("songPool.repeatCount", { count: total(), cells: cells?.() ?? 0 })}
        </p>
      </Show>
    </div>
  );

  /** Every source, in place of the settings. Its own layer, so the menu behind it doesn't move. */
  const Picker = () => {
    const close = () => setPicking(false);
    const take = (index: number) => {
      const next = options()[index];
      if (next) setSource(next);
      playSound("confirm");
      close();
    };
    const list = createListNavigation({
      layer: 1,
      get count() {
        return options().length;
      },
      actions: { back: close },
      onActivate: take,
    });
    onSettled(() => {
      const index = untrack(() => options().findIndex((id) => id === source()));
      if (index > 0) list.select(index, "instant");
      setPeek({ read: () => options()[list.position()] });
      return () => setPeek(undefined);
    });
    const heading = (id: SongPool, index: number) => {
      if (id === "favorites") return t("library.saved");
      if (playlistIdOf(id) !== undefined && playlistIdOf(options()[index - 1] ?? "") === undefined)
        return t("library.playlists");
      return null;
    };
    return (
      <div class="flex max-h-full min-h-0 w-full flex-col gap-3 transition-[opacity,translate] duration-200 ease-out starting:translate-x-4 starting:opacity-0">
        <h3 class="px-2 text-xl font-bold">{t("songPool.from")}</h3>
        <div class="styled-scrollbars flex min-h-0 flex-col gap-1.5 overflow-y-auto pr-2">
          <For each={options()}>
            {(id, index) => {
              const playlist = () => {
                const list = playlistIdOf(id);
                return list === undefined ? undefined : collectionsStore.playlist(list);
              };
              return (
                <>
                  <Show when={heading(id, index())}>
                    {(label) => <span class="mt-2 px-2 text-sm font-bold text-white/60">{label()}</span>}
                  </Show>
                  <button
                    type="button"
                    ref={list.itemRef(index)}
                    class={cn(
                      "flex h-[3.4cqw] w-full shrink-0 cursor-pointer items-center gap-3 rounded-xl px-4 text-left text-lg font-bold",
                      list.isSelected(index()) ? "gradient-party bg-linear-to-r" : "bg-black/20 hover:bg-black/30",
                    )}
                    onPointerMove={(event) => {
                      if ((event.movementX || event.movementY) && !list.isSelected(index())) list.set(index());
                    }}
                    onClick={() => take(index())}
                  >
                    <Show
                      when={playlist()}
                      fallback={<Dynamic component={poolIcon(id)} class="w-[2.2cqw] shrink-0 text-2xl" />}
                    >
                      {(list) => <PlaylistMix songs={list().songs} class="h-[2.4cqw]" />}
                    </Show>
                    <span class="min-w-0 grow truncate">{libraryStore.poolLabel(id)}</span>
                    <Show when={playlist()}>
                      {(list) => <span class="shrink-0 text-base text-white/75">{songCount(list().songs.length)}</span>}
                    </Show>
                    <Show when={id === source()}>
                      <IconCheck class="shrink-0" />
                    </Show>
                  </button>
                </>
              );
            }}
          </For>
        </div>
      </div>
    );
  };

  return { source, items, picking, Preview, Picker };
}

/** The party setup screens: the songs on the left, the settings (or the source list) on the right. */
export function PartySetup(props: { pool: ReturnType<typeof usePartySource>; board?: number; children: JSX.Element }) {
  return (
    <div class="grid min-h-0 grow grid-cols-[38cqw_minmax(0,1fr)] items-center gap-[3cqw]">
      <props.pool.Preview board={props.board} />
      <div class="relative flex h-full min-h-0 flex-col justify-center">
        {/* Stays mounted under the list, so it keeps its place when the list closes. */}
        <div class={cn("flex min-h-0 flex-col", { invisible: props.pool.picking() })}>{props.children}</div>
        <Show when={props.pool.picking()}>
          <div class="absolute inset-0 flex flex-col justify-center px-12 py-[2cqw]">
            <props.pool.Picker />
          </div>
        </Show>
      </div>
    </div>
  );
}

export function PartySetupHints(props: { picking: boolean }) {
  return (
    <KeyHints
      hints={["back", "navigate", "confirm"]}
      backLabel={props.picking ? t("songPool.cancel") : undefined}
      confirmLabel={props.picking ? t("songPool.use") : undefined}
    />
  );
}

/** A Tic Tac Toe board in the chosen size, dealt from the source's covers. */
function BoardPreview(props: { size: number; songs: SongRef[] }) {
  const cells = () => Array.from({ length: props.size * props.size }, (_, i) => i);
  return (
    <div
      class="grid aspect-square w-[24cqw] gap-[0.5cqw]"
      style={{ "grid-template-columns": `repeat(${props.size}, minmax(0, 1fr))` }}
    >
      <For each={cells()}>
        {(cell) => (
          <span class="aspect-square overflow-hidden rounded-[0.6cqw] bg-white/10 shadow-lg">
            <Show when={props.songs.length ? props.songs[cell % props.songs.length] : undefined}>
              {(song) => <Cover song={song()} entry={libraryStore.resolve(song())} />}
            </Show>
          </span>
        )}
      </For>
    </div>
  );
}

/** Shared loads may outlive us. Cancel stops further batches and discards late answers, including on unmount. */
export function usePartyDraw() {
  const [loading, setLoading] = createSignal(false);
  let current: AbortController | undefined;
  const cancel = () => {
    current?.abort();
    current = undefined;
    setLoading(false);
  };
  onSettled(() => () => current?.abort());

  const draw = async (source: SongPool, count: number, ready: (pool: PartyPool) => void, failed?: string[]) => {
    if (current) return;
    const controller = new AbortController();
    current = controller;
    let songs: PartyPool["songs"] = [];
    // Songs to download that didn't come: say so, not that the source is empty.
    let online = false;
    try {
      // Cached entries are usable during an incremental sync. Only wait for a cold catalog.
      if (includesUsdb(source) && libraryStore.status() === "loading") {
        setLoading(true);
        await libraryStore.warm();
        if (controller.signal.aborted) return;
      }
      const candidates = partyCandidates(libraryStore.entries(source), libraryStore.playable);
      online = candidates.online.length > 0;
      if (online) setLoading(true);
      songs = await drawPartySongs(candidates, count, libraryStore.load, controller.signal, failed);
    } catch (error) {
      console.warn("Could not prepare party songs", error);
    } finally {
      if (current === controller && !controller.signal.aborted) {
        current = undefined;
        setLoading(false);
      }
    }
    if (controller.signal.aborted) return;
    if (!songs.length) {
      notify({ message: online ? t("songPool.empty") : emptyMessage(source), intent: "error" });
      return;
    }
    ready({ source, songs });
  };

  const Loading = () => {
    useNavigation(() => ({ enabled: loading(), layer: 2, actions: { back: cancel } }));
    return (
      <Show when={loading()}>
        <div class="absolute inset-0 z-30 flex flex-col items-center justify-center gap-8 bg-black/70 backdrop-blur-md">
          <LoadingPanel title={t("songPool.loading")} progress={null} />
          <Button class="w-[20cqw]" gradient="gradient-party" layer={2} selected onClick={cancel}>
            {t("songPool.cancel")}
          </Button>
        </div>
      </Show>
    );
  };
  return { draw, Loading };
}
