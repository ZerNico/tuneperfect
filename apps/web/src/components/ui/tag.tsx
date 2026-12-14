import type { JSX } from "@solidjs/web";

import { cn } from "~/lib/cn";

/** White boxed uppercase chip, like the game's title chips. */
export default function Tag(props: { children: JSX.Element; class?: string }) {
  return (
    <span
      class={cn(
        "inline-flex h-6 items-center gap-1.5 rounded-[6px] bg-white px-2 text-xs font-bold tracking-wider text-[#101024] uppercase text-box-cap",
        props.class,
      )}
    >
      {props.children}
    </span>
  );
}
