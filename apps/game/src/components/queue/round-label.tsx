import { createMemo, For } from "solid-js";

import { Cover } from "~/components/playlists/rows";
import type { QueueItem } from "~/lib/queue/session";
import { roundSummary } from "~/lib/queue/summary";
import { libraryStore } from "~/stores/library";

export function RoundCover(props: { item: QueueItem }) {
  const covers = createMemo(() =>
    props.item.medley
      ? props.item.medley
          .slice(0, 3)
          .map(({ song }) => song.ref)
          .toReversed()
      : [props.item.ref],
  );
  return (
    <span class="relative block aspect-square h-full shrink-0">
      <For each={covers()} keyed={false}>
        {(ref, index) => {
          const offset = () => (covers().length - 1 - index) * 10;
          return (
            <span
              class="absolute overflow-hidden rounded-[.48cqw] ring-1 ring-black/25"
              style={{
                top: `${offset()}%`,
                left: `${offset()}%`,
                width: covers().length === 1 ? "100%" : "80%",
                "aspect-ratio": "1",
              }}
            >
              <Cover song={ref()} entry={libraryStore.resolve(ref())} />
            </span>
          );
        }}
      </For>
    </span>
  );
}

export function RoundLabel(props: { item: QueueItem }) {
  const summary = createMemo(() => roundSummary(props.item));
  return (
    <>
      <span class="aspect-square h-11/12 max-h-14 shrink-0">
        <RoundCover item={props.item} />
      </span>
      <span class="min-w-0 grow text-left leading-tight">
        <span class="block truncate text-xl font-black">{summary().title}</span>
        <span class="block truncate text-base font-bold text-white/75">{summary().artist}</span>
      </span>
    </>
  );
}
