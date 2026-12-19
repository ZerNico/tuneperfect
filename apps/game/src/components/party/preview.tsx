import { createMemo, Show } from "solid-js";

import SamplePlayer from "~/components/sample-player";
import SongPlayer from "~/components/song-player";
import { reference } from "~/lib/library/catalog";
import { isLocalSong, type Song } from "~/lib/ultrastar/song";
import { libraryStore } from "~/stores/library";
import { settingsStore } from "~/stores/settings";

/** A missing or broken USDB sample says nothing about the actual YouTube playback source. */
export default function PartyPreview(props: { song: Song; onReady?: () => void; onError?: () => void }) {
  const sample = createMemo(() => {
    const song = props.song;
    if (isLocalSong(song)) return null;
    return libraryStore.sampleUrl(libraryStore.resolve(reference(song)));
  });
  return (
    <Show
      when={isLocalSong(props.song) && props.song}
      fallback={
        <>
          <Show when={libraryStore.coverUrl(props.song)}>
            {(url) => <img class="size-full scale-110 object-cover opacity-40 blur-2xl" src={url()} alt="" />}
          </Show>
          <Show when={sample()}>
            {(url) => <SamplePlayer url={url()} playing volume={settingsStore.getVolume("preview")} />}
          </Show>
        </>
      }
    >
      {(song) => (
        <SongPlayer
          mode="preview"
          volume={settingsStore.getVolume("preview")}
          class="h-full w-full opacity-40"
          playing
          song={song()}
          onCanPlayThrough={props.onReady}
          onError={props.onError}
        />
      )}
    </Show>
  );
}
