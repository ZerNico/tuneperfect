import { createMemo, For, Show } from "solid-js";
import IconPhone from "~icons/ph/device-mobile-fill";

import { songCount } from "~/components/playlists/picker";
import { SongShortcut } from "~/components/song-select/song-shortcut";
import { topLayer } from "~/hooks/navigation";
import { cn } from "~/lib/cn";
import { effectsEnabled } from "~/lib/fx";
import { t } from "~/lib/i18n";
import { roundSummary } from "~/lib/queue/summary";
import { queueStore } from "~/stores/queue-state";

import { RoundCover } from "./round-label";

const STACK_SIZE = 4;

/** A single shortcut to Up next. Only the song browser owns the selection here. */
export function QueuePreview(props: { open: () => void }) {
  const count = queueStore.count;
  const requests = queueStore.requestCount;
  // Match the song Start queue will actually play. If nothing is playable, keep
  // the first missing song visible so the host can open the queue to repair it.
  const featured = createMemo(() => queueStore.next() ?? queueStore.state().upcoming[0]);
  const rest = createMemo(() => {
    const id = featured()?.id;
    return queueStore
      .state()
      .upcoming.slice(0, STACK_SIZE + 1)
      .filter((row) => row.id !== id)
      .slice(0, STACK_SIZE);
  });
  return (
    <Show when={count() || requests()}>
      <button
        type="button"
        onClick={() => props.open()}
        class="flex h-fit w-[26cqw] shrink-0 cursor-pointer flex-col gap-3 rounded-[1.4cqw] glass p-4 text-left font-bold hover:brightness-110 [@media(min-aspect-ratio:9/5)]:gap-1.5 [@media(min-aspect-ratio:9/5)]:py-2"
      >
        <span class="flex w-full items-center gap-2 text-2xl font-black">
          {t("queue.upNext")}
          <Show when={count()}>
            <span class="text-base font-bold text-white/75">· {songCount(count())}</span>
          </Show>
          <span class={["ml-auto flex items-center text-white/85", { invisible: topLayer() !== 0 }]}>
            <SongShortcut action="upNext" />
          </span>
        </span>
        <Show when={featured()}>
          {(item) => {
            const song = createMemo(() => roundSummary(item()));
            return (
              <span class="flex h-20 w-full items-center gap-4 [@media(min-aspect-ratio:9/5)]:h-15">
                <RoundCover item={item()} />
                <span class="min-w-0 grow leading-tight">
                  <span class="block truncate text-[1.55cqw] font-black tracking-tight">{song().title}</span>
                  <span class="block truncate text-xl text-white/75">{song().artist}</span>
                </span>
                <Show
                  when={queueStore.playable(item())}
                  fallback={<span class="text-sm text-yellow-200">{t("queue.missing")}</span>}
                >
                  <Show when={item().requester}>
                    {(name) => (
                      <span class="flex max-w-[5.5cqw] items-center gap-1 text-white/90">
                        <IconPhone class="shrink-0" />
                        <span class="truncate">{name()}</span>
                      </span>
                    )}
                  </Show>
                </Show>
              </span>
            );
          }}
        </Show>
        <Show when={rest().length || requests()}>
          <span class="flex w-full items-center gap-3 text-white/80">
            <Show when={rest().length}>
              <span class="flex -space-x-2">
                <For each={rest()} keyed={(item) => item.id}>
                  {(item) => (
                    <span class="relative size-10 overflow-hidden rounded-lg ring-1 ring-black/60 [@media(min-aspect-ratio:9/5)]:size-8">
                      <RoundCover item={item()} />
                    </span>
                  )}
                </For>
              </span>
              <span class="whitespace-nowrap">{t("queue.more", { count: count() - 1 })}</span>
            </Show>
            <Show when={requests()} keyed>
              {(n) => (
                <span
                  class={cn("flex items-center gap-1 whitespace-nowrap text-yellow-200", {
                    "ml-auto": count() > 1,
                    "animate-title-in": effectsEnabled(),
                  })}
                >
                  {n === 1 ? t("queue.request") : t("queue.requestCount", { count: n })}
                </span>
              )}
            </Show>
          </span>
        </Show>
      </button>
    </Show>
  );
}
