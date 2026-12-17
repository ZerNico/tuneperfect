import type { JSX } from "@solidjs/web";
import { cva, type VariantProps } from "cva";

import { cn } from "~/lib/cn";

export const rowButtonVariants = cva({
  base: "flex cursor-pointer items-center rounded-[12px] bg-white/8 px-3 select-none hover:bg-white/12 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white",
  variants: {
    size: {
      /** A 44px setting in a row of them (sort, filters): tapping opens its sheet. */
      toolbar:
        "h-11 min-w-0 shrink-0 justify-center gap-2 text-sm font-bold transition-[scale,background-color] active:scale-[0.97]",
      /** A full-width row that leads somewhere: the songs' source, another search. */
      wide: "min-h-14 w-full gap-3 text-start transition-colors",
    },
  },
  defaultVariants: {
    size: "toolbar",
  },
});

/** A filled button in a row, the way settings and sources show on the song screens. */
export default function RowButton(
  props: VariantProps<typeof rowButtonVariants> & {
    /** For screen readers, when the content doesn't say it all (e.g. "Sort by: Artist"). */
    label?: string;
    /** Opens a sheet. */
    sheet?: boolean;
    class?: string;
    onClick: () => void;
    children: JSX.Element;
  },
) {
  return (
    <button
      type="button"
      aria-haspopup={props.sheet ? "dialog" : undefined}
      aria-label={props.label}
      class={cn(rowButtonVariants({ size: props.size }), props.class)}
      onClick={() => props.onClick()}
    >
      {props.children}
    </button>
  );
}

/** The count of active filters on a filter button. */
export function CountBadge(props: { count: number }) {
  return (
    <span class="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-[6px] bg-white px-1 text-xs font-black text-slate-900 tabular-nums">
      {props.count}
    </span>
  );
}
