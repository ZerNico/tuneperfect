import { useNavigate } from "@tanstack/solid-router";
import { playlistIdOf } from "@tuneperfect/webrtc/contracts/game";
import { createEffect, createMemo, createSignal, For, Repeat, onCleanup, onSettled, Show } from "solid-js";
import IconCheck from "~icons/ph/check-bold";
import IconCloud from "~icons/ph/cloud-fill";
import IconHeart from "~icons/ph/heart-bold";
import IconHeartFill from "~icons/ph/heart-fill";
import IconPlus from "~icons/ph/list-plus-bold";
import IconShuffle from "~icons/ph/shuffle-fill";
import IconVersions from "~icons/ph/stack-fill";
import IconStar from "~icons/ph/star-fill";
import IconStarHalf from "~icons/ph/star-half-fill";
import IconShiftKey from "~icons/sing/shift-key";

import { pickPlaylist } from "~/components/playlists/picker";
import { QueuePreview } from "~/components/queue/preview";
import SamplePlayer from "~/components/sample-player";
import SongPlayer from "~/components/song-player";
import { CatalogLoading } from "~/components/song-select/catalog-loading";
import { DebouncedHighscoreList } from "~/components/song-select/debounced-highscore-list";
import { createSongSelection, SongBrowser } from "~/components/song-select/song-browser";
import { SongShortcut } from "~/components/song-select/song-shortcut";
import { CHIP, type SongInfo } from "~/components/song-select/song-title";
import ChipButton from "~/components/ui/chip-button";
import { createDelayedVisibility } from "~/hooks/delayed-visibility";
import { keyMode, useNavigation } from "~/hooks/navigation";
import { createPreviewSlots } from "~/hooks/preview-slots";
import { checkSpots, useQueueActions } from "~/hooks/queue-actions";
import { t } from "~/lib/i18n";
import { type LibraryEntry, songIdOf } from "~/lib/library/types";
import { useRemoteQueueStart } from "~/lib/queue/remote-start";
import { roundSummary } from "~/lib/queue/summary";
import { playSound } from "~/lib/sound";
import { notify } from "~/lib/toast";
import type { Song } from "~/lib/ultrastar/song";
import { toShuffled } from "~/lib/utils/array";
import { isDuet } from "~/lib/utils/song";
import { firstFacetValue } from "~/lib/utils/song-facets";
import { phoneCover } from "~/lib/webrtc/cover";
import { collectionsStore } from "~/stores/collections";
import { libraryStore } from "~/stores/library";
import { localStore } from "~/stores/local";
import { queueStore } from "~/stores/queue-state";
import { selectionStore } from "~/stores/selection";
import { settingsStore } from "~/stores/settings";
import { songsStore } from "~/stores/songs";
import { usdbStore } from "~/stores/usdb";

function describeSong(item: LibraryEntry): SongInfo {
  const entry = item.online;
  return {
    // The title ID also goes to phones. Never use a filesystem path here.
    id: songIdOf(item.ref),
    ...phoneCover(item),
    artist: item.artist,
    title: item.title,
    meta: [
      item.year?.toString(),
      firstFacetValue(item.genre),
      firstFacetValue(item.language),
      entry?.creator ? `${t("online.by")} ${entry.creator}` : undefined,
    ].filter((v): v is string => !!v),
    duet: (libraryStore.voiceCount(item) ?? 0) > 1,
    isNew: !!item.local && !localStore.isSongPlayed(item.local.hash),
    extras: entry ? (
      <>
        <span class={[CHIP, "bg-black/30"]}>
          <IconCloud /> USDB
        </span>
        <Show when={entry.goldenNotes}>
          <span class={[CHIP, "bg-yellow-300 text-slate-900"]}>{t("online.goldenNotes")}</span>
        </Show>
        <Show when={entry.rating}>{(rating) => <RatingStars rating={rating()} />}</Show>
      </>
    ) : undefined,
  };
}

/** How long a USDB song stays selected before its chart is fetched ahead of Sing. */
const PREFETCH_MS = 1000;

export default function SingScreen() {
  const navigate = useNavigate();
  const queue = useQueueActions();
  useRemoteQueueStart({ loading: queue.loading, next: queue.next, medley: queue.playMedley });
  const selection = createSongSelection();
  const current = selection.selected;
  const [loading, setLoading] = createSignal<LibraryEntry>();
  const [justQueued, setJustQueued] = createSignal<string>();
  let feedback: ReturnType<typeof setTimeout> | undefined;
  let request = 0;
  onCleanup(() => {
    clearTimeout(feedback);
    request++;
  });
  onSettled(() => {
    void songsStore.rescan();
    void libraryStore.warm();
  });

  const toggleFavorite = (item = current()) => {
    if (!item) return;
    collectionsStore.toggleFavorite(item.ref);
    playSound("select");
  };
  const manage = () => void navigate({ to: "/sing/playlists", search: {} });
  const addToQueue = (item: LibraryEntry) => {
    // A song waits in the queue only once.
    if (!queueStore.add(item.ref)) {
      playSound("select");
      notify({ intent: "info", message: t("library.alreadyQueued") });
      return;
    }
    playSound("confirm");
    // Brief feedback on this song only, without covering the queue count or the Start menu.
    clearTimeout(feedback);
    setJustQueued(item.key);
    feedback = setTimeout(() => setJustQueued(undefined), 950);
  };
  const queueLabel = () =>
    `${t("library.upNext")} · ${queueStore.count()}${queueStore.requestCount() ? ` (+${queueStore.requestCount()})` : ""}`;
  function stage(songs: Song[], mode: "single" | "medley") {
    playSound("confirm");
    selectionStore.set(songs, mode);
    void navigate({ to: "/sing/select" });
  }
  const cancelLoad = () => {
    request++;
    setLoading(undefined);
  };
  useNavigation(() => ({ layer: 3, enabled: !!loading(), actions: { back: cancelLoad } }));
  // Most charts load in a moment. The overlay only shows for slow ones, and then without flashing.
  const shownLoad = createDelayedVisibility(loading);
  const shownQueueLoad = createDelayedVisibility(() => !loading() && queue.loading() && queueStore.next());
  // A USDB song that stays selected gets its chart ahead of time, so Sing rarely waits at all.
  // One song at a time, and only after the selection rests, so browsing doesn't fetch every chart.
  // A memo in front: effects don't compare, and only a real change of the song to fetch restarts the wait.
  const prefetch = createMemo(() => {
    const item = current();
    return item?.online && !loading() && libraryStore.status() === "ready" && libraryStore.playable(item)
      ? item
      : undefined;
  });
  createEffect(prefetch, (item) => {
    if (!item) return;
    const timer = setTimeout(() => void libraryStore.load(item).catch(() => {}), PREFETCH_MS);
    return () => clearTimeout(timer);
  });
  async function play(entry: LibraryEntry) {
    if (loading() || queue.loading()) return;
    if (!checkSpots()) return;
    if (entry.local) return stage([entry.local], "single");
    if (libraryStore.status() === "signed-out" || libraryStore.status() === "offline") {
      notify({
        message: t(libraryStore.status() === "offline" ? "library.offline" : "online.loginRequired"),
        intent: "error",
      });
      return;
    }
    const id = ++request;
    setLoading(entry);
    try {
      const song = await (libraryStore.playable(entry) ? libraryStore.load(entry) : libraryStore.retry(entry));
      if (id === request && current()?.key === entry.key) stage([song], "single");
    } catch {
      if (id !== request) return;
      libraryStore.markFailed(entry.ref);
      notify({ message: t("online.loadFailed"), intent: "error" });
    } finally {
      if (id === request) setLoading(undefined);
    }
  }

  // Random medleys still start directly, independently of the queue.
  const startRandomMedley = () => {
    const pool = songsStore.songs().filter((song) => !isDuet(song));
    if (!pool.length || !checkSpots()) return;
    stage(
      pool.length >= 5
        ? toShuffled(pool).slice(0, 5)
        : Array.from({ length: 5 }, () => pool[Math.floor(Math.random() * pool.length)]!),
      "medley",
    );
  };
  useNavigation(() => {
    const item = current();
    return {
      actions: {
        favorite: item ? () => toggleFavorite(item) : null,
        "queue-song": item ? () => addToQueue(item) : null,
        "open-queue": () => queue.open(),
        "start-random-medley": songsStore.songs().length ? startRandomMedley : null,
      },
    };
  });

  const usesOnline = createMemo(() => {
    const pool = libraryStore.pool();
    if (pool === "local") return false;
    if (pool === "mixed" || pool === "usdb") return true;
    const playlist = playlistIdOf(pool);
    if (playlist !== undefined) return collectionsStore.playlist(playlist)?.songs.some((ref) => ref.source === "usdb");
    if (pool === "favorites") return collectionsStore.favorites().some((ref) => ref.source === "usdb");
    return collectionsStore.recent().some((entry) => entry.ref.source === "usdb");
  });
  const waiting = createMemo(() => !!usesOnline() && usdbStore.initialized() && libraryStore.status() === "loading");
  const previews = createPreviewSlots(
    () => (waiting() ? null : current()),
    (item) => item.local?.hash ?? `${item.key}:${item.online?.sampleUrl}`,
  );
  const back = () => void navigate({ to: "/home" });
  const reconnect = () => {
    if (libraryStore.status() === "signed-out") void navigate({ to: "/settings/usdb" });
    else void libraryStore.warm();
  };
  const emptyLabel = () => {
    const pool = libraryStore.pool();
    if (libraryStore.entries(pool).length) return t("online.noResults");
    if (pool === "favorites") return t("library.emptyFavorites");
    if (pool === "recent") return t("library.emptyRecent");
    if (playlistIdOf(pool) !== undefined) return t("library.emptyPlaylist");
    if (pool === "local") return t(songsStore.hasSongFolders() ? "library.checkFolders" : "library.addFolder");
    return libraryStore.statusMessage() ?? t("online.noResults");
  };
  return (
    <>
      <div inert={waiting()}>
        <SongBrowser
          describe={describeSong}
          waiting={waiting()}
          onBack={back}
          onConfirm={play}
          emptyLabel={emptyLabel()}
          selection={selection}
          status={usesOnline() ? libraryStore.statusMessage() : null}
          reconnect={libraryStore.status() === "offline" ? undefined : reconnect}
          onManage={manage}
          queueLabel={queueLabel()}
          onQueue={() => queue.open()}
          onToggleFavorite={toggleFavorite}
          onAddToQueue={addToQueue}
          songMenu={(item) => [
            {
              label: (
                <span class="flex items-center gap-2">
                  <IconPlus />
                  {t("library.saveSong")}
                </span>
              ),
              action: () => pickPlaylist(item.ref),
            },
            ...(selection.versions()
              ? [
                  {
                    label: (
                      <span class="flex items-center gap-2">
                        <IconVersions />
                        {t("library.chooseVersion")} · {t("library.versions", { count: selection.versions()!.length })}
                      </span>
                    ),
                    action: () => void selection.pickVersion(),
                  },
                ]
              : []),
          ]}
          actions={(item) => {
            const liked = () => collectionsStore.favorite(item.ref);
            return (
              <>
                <ChipButton
                  grouped
                  icon={liked() ? IconHeartFill : IconHeart}
                  label={t(liked() ? "library.unfavorite" : "library.favorite")}
                  class={liked() ? "text-red-400" : undefined}
                  onClick={() => toggleFavorite(item)}
                  hint={<SongShortcut action="favorite" />}
                />
                <ChipButton grouped onClick={() => addToQueue(item)} hint={<SongShortcut action="queue" />}>
                  <span class="grid" aria-live="polite">
                    <span
                      class={[
                        "col-start-1 row-start-1",
                        { invisible: justQueued() === item.key || queueStore.queued(item.ref) },
                      ]}
                    >
                      {t("library.addQueue")}
                    </span>
                    <span
                      class={[
                        "col-start-1 row-start-1 flex items-center justify-center gap-1.5",
                        { invisible: justQueued() !== item.key && !queueStore.queued(item.ref) },
                      ]}
                    >
                      <IconCheck />
                      {t("library.addedQueue")}
                    </span>
                  </span>
                </ChipButton>
              </>
            );
          }}
          menuItems={[
            ...(songsStore.songs().length
              ? [
                  {
                    label: (
                      <span class="flex items-center gap-2">
                        <IconShuffle />
                        {t("sing.menu.startRandomMedley")}
                      </span>
                    ),
                    hint: (
                      <Show when={keyMode() === "keyboard"}>
                        <IconShiftKey />
                        <span class="text-xs font-bold">+ D</span>
                      </Show>
                    ),
                    shortcut: "start-random-medley" as const,
                    action: startRandomMedley,
                  },
                ]
              : []),
            ...(libraryStore.status() === "error" || libraryStore.status() === "signed-out"
              ? [{ label: libraryStore.statusMessage(), action: reconnect }]
              : []),
          ]}
          side={(item, view) => (
            <>
              <QueuePreview open={() => queue.open()} />
              <Show when={item()?.local}>
                {(song) => (
                  <DebouncedHighscoreList
                    songHash={song().hash}
                    class={
                      view === "list"
                        ? "w-full flex-1"
                        : view === "coverflow" && (queueStore.count() || queueStore.requestCount())
                          ? // Use the space alongside the center toolbar, above the unselected covers.
                            "-mb-12 w-full flex-1"
                          : "h-full w-[21cqw]"
                    }
                  />
                )}
              </Show>
            </>
          )}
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
                        class="h-full w-full opacity-60"
                        playing={preview.playing()}
                        song={song()}
                      />
                    )}
                  </Show>
                  <Show when={preview.item()?.online}>
                    <Show when={libraryStore.coverUrl(preview.item())}>
                      {(url) => <img alt="" src={url()} class="size-full scale-110 object-cover opacity-40 blur-2xl" />}
                    </Show>
                    <SamplePlayer
                      url={libraryStore.sampleUrl(preview.item())}
                      volume={settingsStore.getVolume("preview")}
                      playing={preview.playing() && !loading()}
                    />
                  </Show>
                </div>
              )}
            </For>
          }
        />
      </div>
      <Show when={waiting()}>
        <CatalogLoading onBack={back} />
      </Show>
      <Show when={shownLoad()}>{(entry) => <ChartLoading title={entry().title} onBack={cancelLoad} />}</Show>
      {/* Starting the queue can download a USDB chart first. */}
      <Show when={shownQueueLoad()}>{(item) => <ChartLoading title={roundSummary(item()).title} />}</Show>
    </>
  );
}

/** Covers the screen while a USDB chart loads. */
function ChartLoading(props: { title: string; onBack?: () => void }) {
  return (
    <div class="absolute inset-0 z-30 flex flex-col items-center justify-center gap-5 bg-black/65 backdrop-blur-md">
      <div class="text-xl font-bold">{t("library.checking")}</div>
      <div class="max-w-[75%] truncate text-4xl font-black">{props.title}</div>
      <Show when={props.onBack}>
        {(onBack) => <ChipButton onClick={onBack()}>{t("common.keyHints.back")}</ChipButton>}
      </Show>
    </div>
  );
}

function RatingStars(props: { rating: number }) {
  const full = () => Math.floor(props.rating);
  const half = () => props.rating % 1 >= 0.25;
  return (
    <span class={[CHIP, "gap-[0.15cqw] bg-black/30 text-yellow-300"]}>
      <Repeat count={full()}>{() => <IconStar />}</Repeat>
      <Show when={half()}>
        <IconStarHalf />
      </Show>
      <Repeat count={Math.max(0, 5 - full() - (half() ? 1 : 0))}>{() => <IconStar class="text-white/25" />}</Repeat>
    </span>
  );
}
