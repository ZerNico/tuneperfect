import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

import { cn } from "~/lib/cn";

/** Game screenshots, captured from the game with demo data. */
export const SHOTS = {
  singGroup: "/images/shots/sing-group.webp",
  select: "/images/shots/select.webp",
};

/**
 * A game screen: a screenshot, or live children (sized in `cqw`, so a recreation scales
 * like the real screen).
 */
export default function Screen(props: { src?: string; alt?: string; class?: string; children?: JSX.Element }) {
  return (
    <div
      class={cn(
        "[container-type:inline-size] relative aspect-video overflow-hidden rounded-[clamp(0.75rem,2vw,1.35rem)] bg-[#14142e] shadow-2xl ring-1 shadow-black/25 ring-white/10",
        props.class,
      )}
    >
      <Show when={props.src}>
        <img src={props.src} alt={props.alt} loading="lazy" decoding="async" class="size-full object-cover" />
      </Show>
      {props.children}
    </div>
  );
}
