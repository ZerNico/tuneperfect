import { createMemo, For, Show } from "solid-js";

import KeyHints from "~/components/key-hints";
import { RoundCover } from "~/components/queue/round-label";
import Avatar from "~/components/ui/avatar";
import Button from "~/components/ui/button";
import { createListNavigation } from "~/hooks/list-navigation";
import type { useQueueActions } from "~/hooks/queue-actions";
import { cn } from "~/lib/cn";
import { effectsEnabled } from "~/lib/fx";
import { t } from "~/lib/i18n";
import { roundSummary } from "~/lib/queue/summary";
import { playSound } from "~/lib/sound";
import { queueStore } from "~/stores/queue-state";

/**
 * The score screen's footer during a queue: one row, key hints on the left and the next song
 * on the right, so nothing ever sits below the hints or pushes the scores around.
 */
export default function UpNext(props: { actions: ReturnType<typeof useQueueActions> }) {
  const next = createMemo(queueStore.next);
  const entry = createMemo(() => {
    const item = next();
    return item && roundSummary(item);
  });
  // Only singers actually picked for this song. The ones remembered from earlier rounds only
  // prefill singer selection and aren't news.
  const singers = createMemo(() => {
    const item = next();
    if (!item?.lineup?.some(Boolean)) return [];
    return queueStore.lineupFor(item).players.map(({ player }) => player);
  });
  const controls = createMemo(() => {
    const item = next();
    return [
      ...(item
        ? [
            { label: t("queue.next"), run: () => props.actions.next() },
            {
              label: t("queue.skip"),
              run: () => {
                queueStore.remove(item.id);
                list.set(0);
              },
            },
          ]
        : [{ label: t("score.continue"), run: props.actions.finish }]),
      // The queue only matters while something waits in it.
      ...(queueStore.count() || queueStore.requestCount()
        ? [
            {
              label: queueStore.requestCount()
                ? `${t("queue.requests")} · ${queueStore.requestCount()}`
                : t("queue.title"),
              run: () => props.actions.open(true),
            },
          ]
        : []),
      // Next song is optional: a visible way back to the songs, not just the Back hint.
      ...(item ? [{ label: t("common.keyHints.back"), run: props.actions.finish }] : []),
    ];
  });
  const list = createListNavigation({
    get count() {
      return controls().length;
    },
    keys: ["right", "left"],
    actions: { back: () => props.actions.finish() },
  });
  return (
    // Exactly the height of the score screen's Skip row, so the hints don't move when this appears.
    <div class="flex h-12 items-center justify-between gap-8">
      <KeyHints hints={controls().length > 1 ? ["back", "navigate", "confirm"] : ["back", "confirm"]} />
      <div class={cn("flex min-w-0 items-center gap-6", { "animate-title-in": effectsEnabled() })}>
        <Show
          when={next()}
          fallback={
            <Show when={queueStore.count()}>
              <span class="truncate text-lg font-black">{t("queue.unavailable")}</span>
            </Show>
          }
        >
          {(item) => (
            <div class="flex min-w-0 items-center gap-3">
              <div class="size-12 shrink-0 overflow-hidden rounded-lg">
                <RoundCover item={item()} />
              </div>
              <div class="max-w-[20cqw] min-w-0 leading-tight">
                <div class="truncate text-sm font-bold text-green-200">
                  {t("queue.upNext")} · {entry()?.artist}
                </div>
                <div class="truncate text-lg font-black">{entry()?.title}</div>
              </div>
              <Show when={singers().length}>
                <div class="flex shrink-0 -space-x-2">
                  <For each={singers()}>
                    {(player) => (
                      <span title={player.username ?? undefined}>
                        <Avatar user={player} class="size-[2.2cqw] ring-2 ring-black/50" />
                      </span>
                    )}
                  </For>
                </div>
              </Show>
            </div>
          )}
        </Show>
        <div class="flex shrink-0 flex-row-reverse gap-3">
          <For each={controls()}>
            {(button, i) => (
              <Button
                size="sm"
                gradient="gradient-sing"
                class="min-w-26 px-5"
                selected={list.isSelected(i())}
                loading={props.actions.loading() && list.isSelected(i())}
                onMouseEnter={() => list.set(i())}
                onClick={() => {
                  playSound("confirm");
                  button.run();
                }}
              >
                {button.label}
              </Button>
            )}
          </For>
        </div>
      </div>
    </div>
  );
}
