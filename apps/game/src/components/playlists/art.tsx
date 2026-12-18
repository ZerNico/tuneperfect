import { For, Show } from "solid-js";
import IconMusic from "~icons/ph/music-notes-fill";

import { type ClassValue, cn } from "~/lib/cn";
import type { SongRef } from "~/lib/library/types";
import { libraryStore } from "~/stores/library";

import { Cover } from "./rows";

function Card(props: { song: SongRef; class: ClassValue }) {
  return (
    <span class={cn("absolute aspect-square overflow-hidden rounded-[1.2cqw] shadow-2xl", props.class)}>
      <Cover song={props.song} entry={libraryStore.resolve(props.song)} />
    </span>
  );
}

/** A playlist's first covers as a fanned stack: the first song in front, the next two behind it. */
export function PlaylistDeck(props: { songs: SongRef[]; class?: ClassValue }) {
  return (
    <div class={cn("relative aspect-[3/2]", props.class)}>
      <Show
        when={props.songs[0]}
        fallback={
          <span class="absolute inset-y-0 left-1/2 grid aspect-square -translate-x-1/2 place-items-center rounded-[1.6cqw] bg-white/10 text-[6cqw] text-green-200">
            <IconMusic />
          </span>
        }
      >
        {(front) => (
          <>
            <Show when={props.songs[1]}>
              {(song) => <Card song={song()} class="top-[8%] left-[1%] h-[84%] -rotate-9 brightness-80" />}
            </Show>
            <Show when={props.songs[2]}>
              {(song) => <Card song={song()} class="top-[8%] right-[1%] h-[84%] rotate-9 brightness-80" />}
            </Show>
            <Card song={front()} class="top-0 left-1/2 h-full -translate-x-1/2" />
          </>
        )}
      </Show>
    </div>
  );
}

/** Small square artwork for a playlist row: one cover, or four in a grid. */
export function PlaylistMix(props: { songs: SongRef[]; class?: ClassValue }) {
  return (
    <span class={cn("aspect-square shrink-0 overflow-hidden rounded-lg bg-white/10", props.class)}>
      <Show
        when={props.songs.length > 1}
        fallback={
          <Show when={props.songs[0]} fallback={<IconMusic class="size-full p-[22%] text-green-200" />}>
            {(song) => <Cover song={song()} entry={libraryStore.resolve(song())} />}
          </Show>
        }
      >
        <span class="grid size-full grid-cols-2 grid-rows-2">
          <For each={[0, 1, 2, 3]}>
            {(i) => {
              const song = () => props.songs[i % props.songs.length]!;
              return <Cover song={song()} entry={libraryStore.resolve(song())} />;
            }}
          </For>
        </span>
      </Show>
    </span>
  );
}
