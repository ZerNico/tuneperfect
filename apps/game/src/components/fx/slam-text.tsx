import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";

import { type ClassValue, cn } from "~/lib/cn";
import { effectsEnabled } from "~/lib/fx";

interface SlamTextProps {
  /** Changing this value replays the slam animation. */
  trigger: unknown;
  class?: ClassValue;
  style?: JSX.CSSProperties;
  children: JSX.Element;
}

/** Content that slams in (big and blurred, then overshoots) whenever `trigger` changes. */
export default function SlamText(props: SlamTextProps) {
  return (
    <Show when={{ trigger: props.trigger }} keyed>
      {(_) => (
        <span class={cn("inline-block", { "animate-slam": effectsEnabled() }, props.class)} style={props.style}>
          {props.children}
        </span>
      )}
    </Show>
  );
}
