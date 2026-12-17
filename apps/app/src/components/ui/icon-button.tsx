import type { JSX } from "@solidjs/web";
import { cva, type VariantProps } from "cva";

import { cn } from "~/lib/cn";

/** A square 44px button with a 20px glyph. Exported for triggers that render their own element (menus, dialogs). */
export const iconButtonVariants = cva({
  base: "flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-[12px] text-xl transition-[scale,background-color,color,opacity] select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white active:scale-95 disabled:cursor-not-allowed disabled:opacity-40",
  variants: {
    intent: {
      /** On a filled background, e.g. a page header's action. */
      solid: "bg-white/10 text-white hover:bg-white/15",
      /** No fill until hovered: in rows and headers. */
      ghost: "text-white/70 hover:bg-white/10 hover:text-white",
      gradient: "gradient-accent text-white hover:opacity-90",
      danger: "text-red-300 hover:bg-red-400/10",
    },
  },
  defaultVariants: {
    intent: "solid",
  },
});

export default function IconButton(
  props: VariantProps<typeof iconButtonVariants> & {
    /** What it does, for screen readers: there's no text. */
    label: string;
    children: JSX.Element;
    onClick?: () => void;
    disabled?: boolean;
    class?: string;
  },
) {
  return (
    <button
      type="button"
      aria-label={props.label}
      class={cn(iconButtonVariants({ intent: props.intent }), props.class)}
      disabled={props.disabled}
      onClick={() => props.onClick?.()}
    >
      {props.children}
    </button>
  );
}
