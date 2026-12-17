import { Dynamic, type JSX } from "@solidjs/web";
import { Show } from "solid-js";

import { cn } from "~/lib/cn";

/**
 * The small uppercase heading over a group on a page, in a card or a sheet ("Players · 3", "Account"). The page
 * title is the PageHeader, the dialog title the Dialog's own.
 */
export default function SectionHeading(props: {
  children: JSX.Element;
  /** Shown after the heading, e.g. how many rows follow. */
  count?: number;
  /** h2 on a page, h3 inside a section or a sheet. */
  level?: 2 | 3;
  class?: string;
}) {
  return (
    <Dynamic
      component={props.level === 3 ? "h3" : "h2"}
      class={cn("text-xs font-black tracking-[0.2em] text-white/50 uppercase", props.class)}
    >
      {props.children}
      <Show when={props.count !== undefined}> · {props.count}</Show>
    </Dynamic>
  );
}
