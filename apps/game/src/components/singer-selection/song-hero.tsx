import type { JSX } from "@solidjs/web";
import { createMemo, For, Show } from "solid-js";

import { cn } from "~/lib/cn";
import { coverTransition } from "~/lib/round-transition";

interface SongHeroProps {
  title: string;
  subtitle: string;
  /** One cover, or several fanned out for a medley. */
  covers: string[];
  children?: JSX.Element;
}

export function SongHero(props: SongHeroProps) {
  const covers = createMemo(() => props.covers.filter(Boolean).slice(0, 3).toReversed());
  return (
    <div class="flex max-w-280 items-center justify-center gap-10 px-12">
      <Show when={covers().length > 0}>
        <div class="relative h-[17cqh] shrink-0" style={{ width: `calc(17cqh + ${(covers().length - 1) * 3}cqh)` }}>
          <For each={covers()}>
            {(cover, index) => (
              <img
                class="song-art absolute top-0 aspect-square h-full rounded-[1.4cqw] object-cover"
                style={{
                  "--art": props.covers.length === 1 ? coverTransition(cover) : "none",
                  left: `${(covers().length - 1 - index()) * 3}cqh`,
                  transform: covers().length > 1 ? `rotate(${-4 + index() * 4}deg)` : undefined,
                }}
                src={cover}
                alt=""
              />
            )}
          </For>
        </div>
      </Show>
      <div class={cn("flex min-w-0 flex-col gap-3", { "items-center text-center": !covers().length })}>
        <span class="text-xl font-bold text-white/80">{props.subtitle}</span>
        <span
          class={cn("line-clamp-2 pb-[0.1em] text-5xl leading-tight font-black tracking-tight", {
            "song-heading": props.covers.length === 1,
          })}
        >
          {props.title}
        </span>
        {props.children}
      </div>
    </div>
  );
}
