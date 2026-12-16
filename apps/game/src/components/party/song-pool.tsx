import { createEffect, createMemo, createSignal, onSettled, Show, untrack } from "solid-js";

import LoadingPanel from "~/components/loading-panel";
import { type MenuItem, select } from "~/components/menu";
import Button from "~/components/ui/button";
import { useNavigation } from "~/hooks/navigation";
import { formatNumber, t } from "~/lib/i18n";
import type { SongPool } from "~/lib/library/types";
import { drawPartySongs, type PartyPool, partyCandidates } from "~/lib/party/song-pool";
import { notify } from "~/lib/toast";
import { collectionsStore } from "~/stores/collections";
import { libraryStore } from "~/stores/library";

/** A local-only playlist or favorites list should never wait for the USDB catalog. */
function includesUsdb(source: SongPool) {
  if (source === "favorites") return collectionsStore.favorites().some((ref) => ref.source === "usdb");
  if (source.startsWith("playlist:")) {
    return collectionsStore.playlist(source.slice("playlist:".length))?.songs.some((ref) => ref.source === "usdb");
  }
  return source === "usdb" || source === "mixed";
}

/** A draft source belongs to the settings screen, not to the browser or a resumable game. */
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
  createEffect(
    () => includesUsdb(source()),
    (online) => {
      if (online) void untrack(libraryStore.warm);
    },
  );
  const candidates = createMemo(() => partyCandidates(libraryStore.entries(source()), libraryStore.playable));
  const summary = () => {
    const { local, online } = candidates();
    const total = local.length + online.length;
    if (!total && includesUsdb(source())) {
      const status = libraryStore.status();
      if (status === "loading") return t("library.loading");
      if (status === "offline") return t("library.offline");
      if (status === "signed-out" || status === "disabled") return t("library.signedOut");
    }
    if (!total) return t("songPool.empty");
    const counts = t("songPool.candidates", { local: formatNumber(local.length), online: formatNumber(online.length) });
    return total < (cells?.() ?? 0) ? `${counts} · ${t("songPool.repeat")}` : counts;
  };
  const items = (): MenuItem[] => [
    select<SongPool>({
      label: t("songPool.from"),
      value: source,
      options,
      onChange: setSource,
      renderValue: (value) => value && libraryStore.poolLabel(value),
    }),
    {
      type: "custom",
      interactive: false,
      render: () => <div class="mb-1 text-center text-base font-semibold text-white/75">{summary()}</div>,
    },
  ];
  return { source, items };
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
    try {
      // Cached entries are usable during an incremental sync. Only wait for a cold catalog.
      if (includesUsdb(source) && libraryStore.status() === "loading") {
        setLoading(true);
        await libraryStore.warm();
        if (controller.signal.aborted) return;
      }
      const candidates = partyCandidates(libraryStore.entries(source), libraryStore.playable);
      if (candidates.online.length) setLoading(true);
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
      notify({ message: t("songPool.empty"), intent: "error" });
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
