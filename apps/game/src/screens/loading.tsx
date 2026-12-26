import { useNavigate, getRouteApi } from "@tanstack/solid-router";
import { createMemo, createSignal, onSettled, untrack } from "solid-js";

import Layout from "~/components/layout";
import LoadingPanel from "~/components/loading-panel";
import { t } from "~/lib/i18n";
import { native } from "~/lib/native/client";
import type { ParseSongsEvent } from "~/lib/native/contract";
import { countSetup } from "~/lib/usage";
import { tryCatch } from "~/lib/utils/try-catch";
import { settingsStore } from "~/stores/settings";
import { songsStore } from "~/stores/songs";

const route = getRouteApi("/loading");

export default function LoadingScreen() {
  const navigate = useNavigate();
  const search = route.useSearch();
  const [currentSong, setCurrentSong] = createSignal("");
  const [currentSongs, setCurrentSongs] = createSignal(0);
  const [totalSongs, setTotalSongs] = createSignal(0);

  const onProgress = (event: ParseSongsEvent) => {
    if (event.type === "start") {
      setTotalSongs(event.total);
    } else if (event.type === "progress") {
      // Progress is throttled on the native side and carries the count done so far.
      setCurrentSongs(event.done);
      // Just the file name: the folders are the same for every song and push it out of view.
      setCurrentSong(
        event.song
          .split(/[\\/]/)
          .pop()
          ?.replace(/\.[^.]+$/, "") ?? event.song,
      );
    }
  };

  onSettled(() => {
    // The library load belongs to the store and finishes either way; only moving on is this screen's.
    let left = false;
    const load = async () => {
      const [_error, songPathArgs] = await tryCatch(native.app.songPaths());

      await songsStore.updateLocalSongs(songPathArgs ?? songsStore.paths(), (event) => {
        if (!left) onProgress(event);
      });
      songsStore.watch();
      untrack(() =>
        countSetup({
          general: settingsStore.general(),
          microphones: settingsStore.microphones().length,
          songs: songsStore.songs().length,
        }),
      );

      if (!left) void navigate({ to: search().redirect });
    };
    void load();
    return () => {
      left = true;
    };
  });

  const progress = createMemo(() => (totalSongs() === 0 ? null : (currentSongs() / totalSongs()) * 100));

  return (
    <Layout>
      <div class="flex grow items-center justify-center p-4">
        <LoadingPanel
          title={t("loading.title")}
          progress={progress()}
          count={totalSongs() > 0 ? `${currentSongs()} / ${totalSongs()}` : undefined}
          detail={currentSong()}
        />
      </div>
    </Layout>
  );
}
