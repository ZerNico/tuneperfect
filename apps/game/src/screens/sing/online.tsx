import { useNavigate } from "@tanstack/solid-router";
import { createSignal, For, onSettled, Show } from "solid-js";
import IconStar from "~icons/ph/star-fill";
import IconStarHalf from "~icons/ph/star-half-fill";

import SamplePlayer from "~/components/sample-player";
import { createSongBrowserState, SongBrowser } from "~/components/song-select/song-browser";
import { CHIP, type SongInfo } from "~/components/song-select/song-title";
import { createPreviewSlots } from "~/hooks/preview-slots";
import type { SortOption } from "~/hooks/use-song-filter";
import { cn } from "~/lib/cn";
import { t } from "~/lib/i18n";
import { native, safe } from "~/lib/native/client";
import { usdbSampleUrl } from "~/lib/native/media";
import { playSound } from "~/lib/sound";
import { notify } from "~/lib/toast";
import { firstFacetValue } from "~/lib/utils/song-facets";
import { selectionStore } from "~/stores/selection";
import { settingsStore } from "~/stores/settings";
import { type UsdbSearchEntry, usdbStore } from "~/stores/usdb";

const ONLINE_SORT_OPTIONS: SortOption[] = ["views", "artist", "title", "year"];

// Module level: search, filters, sort and the selected song survive a round and coming back.
const browserState = createSongBrowserState("views");

const describeEntry = (entry: UsdbSearchEntry): SongInfo => ({
  id: String(entry.songId),
  artist: entry.artist,
  title: entry.title,
  meta: [
    entry.year?.toString(),
    firstFacetValue(entry.genre),
    firstFacetValue(entry.language),
    entry.creator ? `${t("online.by")} ${entry.creator}` : undefined,
  ].filter((value): value is string => !!value),
  duet: false,
  isNew: false,
  extras: (
    <>
      <Show when={entry.goldenNotes}>
        <span class={`bg-yellow-300 text-slate-900 ${CHIP}`}>{t("online.goldenNotes")}</span>
      </Show>
      <Show when={entry.rating}>{(rating) => <RatingStars rating={rating()} />}</Show>
    </>
  ),
});

export default function OnlineSearchScreen() {
  const navigate = useNavigate();
  const [startingGame, setStartingGame] = createSignal(false);
  const [selected, setSelected] = createSignal<UsdbSearchEntry | null>(null);
  // Keyed by URL too: a catalog sync can change a song's sample.
  const samples = createPreviewSlots(
    () => (selected()?.sampleUrl ? selected() : null),
    (entry) => `${entry.songId}:${entry.sampleUrl}`,
  );

  // Back stays available while a song loads: once the screen is gone, its answer is dropped.
  let left = false;
  onSettled(() => () => {
    left = true;
  });

  const play = async (entry: UsdbSearchEntry) => {
    if (startingGame()) return;
    setStartingGame(true);
    playSound("confirm");

    const [error, usdbSong] = await safe(native.usdb.getSong({ songId: entry.songId }));
    if (left) return;
    if (error) {
      console.error("Failed to load online song:", error);
      notify({ message: t("online.loadFailed"), intent: "error" });
      setStartingGame(false);
      return;
    }

    selectionStore.set([usdbSong], "single");
    navigate({ to: "/sing/select" });
  };

  return (
    <SongBrowser
      title={t("online.title")}
      state={browserState}
      items={usdbStore.catalog()}
      getId={(entry) => String(entry.songId)}
      describe={describeEntry}
      coverOf={(entry) => entry.coverUrl}
      lazyCovers
      sortOptions={ONLINE_SORT_OPTIONS}
      searchIndex={usdbStore.searchIndex}
      showTypeFilter={false}
      countLabel={(filtered, total) =>
        filtered !== total
          ? t("sing.songCount.filtered", { filtered, total })
          : t("online.songsCached", { count: total })
      }
      onBack={() => navigate({ to: "/sing" })}
      onConfirm={play}
      onSelectedChange={setSelected}
      background={
        <>
          <Show when={selected()?.coverUrl} keyed>
            {(url) => (
              // Blurred cover of the selected song; "hide" played in reverse fades it in.
              <div class="absolute inset-0 animate-[hide_0.4s_ease-out_reverse_both] overflow-hidden">
                <img class="h-full w-full scale-110 object-cover opacity-40 blur-2xl" src={url} alt="" />
              </div>
            )}
          </Show>
          <For each={samples}>
            {(sample) => (
              <SamplePlayer
                url={sample.item()?.sampleUrl ? usdbSampleUrl(sample.item()!.sampleUrl!) : null}
                // Quiet while the chosen song loads, so the confirm sound plays on its own.
                playing={sample.playing() && !startingGame()}
                volume={settingsStore.getVolume("preview")}
              />
            )}
          </For>
        </>
      }
    />
  );
}

function RatingStars(props: { rating: number }) {
  const full = () => Math.floor(props.rating);
  const half = () => props.rating % 1 >= 0.25;
  const empty = () => 5 - full() - (half() ? 1 : 0);

  return (
    <span class={cn(CHIP, "gap-[0.15cqw] bg-black/30 text-yellow-300")}>
      <For each={Array.from({ length: full() })}>{() => <IconStar />}</For>
      <Show when={half()}>
        <IconStarHalf />
      </Show>
      <For each={Array.from({ length: Math.max(0, empty()) })}>{() => <IconStar class="text-white/25" />}</For>
    </span>
  );
}
