import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

import { cn } from "~/lib/cn";

/**
 * Nothing to show (yet): an optional icon, a title, an optional explanation and action. The default fills a page or
 * a list that's the page's content; `compact` is a box for an empty section among others (an empty queue, a failed
 * load) and leaves out the icon.
 */
export default function EmptyState(props: {
  title: JSX.Element;
  description?: JSX.Element;
  icon?: JSX.Element;
  /** The icon on the section's gradient tile, for an empty state that invites to start something. */
  accent?: boolean;
  action?: JSX.Element;
  compact?: boolean;
  class?: string;
}) {
  return (
    <Show
      when={!props.compact}
      fallback={
        <div
          class={cn("flex flex-col items-center gap-3 rounded-[12px] bg-white/6 px-4 py-6 text-center", props.class)}
        >
          <div class="flex flex-col gap-1">
            <p class="text-white/70">{props.title}</p>
            <Show when={props.description}>
              <p class="text-sm text-white/55">{props.description}</p>
            </Show>
          </div>
          <Show when={props.action}>{props.action}</Show>
        </div>
      }
    >
      <div class={cn("flex flex-col items-center gap-2 px-4 py-12 text-center", props.class)}>
        <Show when={props.icon}>
          <span
            class={cn(
              "mb-1 flex items-center justify-center",
              props.accent ? "gradient-accent size-16 rounded-[16px] text-3xl" : "text-4xl text-white/45",
            )}
            aria-hidden="true"
          >
            {props.icon}
          </span>
        </Show>
        <p class="text-lg font-bold">{props.title}</p>
        <Show when={props.description}>
          <p class="max-w-xs text-[15px] text-white/60">{props.description}</p>
        </Show>
        <Show when={props.action}>
          <div class="mt-3">{props.action}</div>
        </Show>
      </div>
    </Show>
  );
}
