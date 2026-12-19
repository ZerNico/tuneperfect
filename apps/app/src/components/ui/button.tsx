import type { JSX } from "@solidjs/web";
import { Link, type LinkProps as TanstackLinkProps } from "@tanstack/solid-router";
import { Button as UiButton } from "@ui-sdk/solid/button";
import { cva, type VariantProps } from "cva";
import { Show } from "solid-js";
import LoaderCircle from "~icons/ph/circle-notch-bold";

import { cn } from "~/lib/cn";

interface ButtonProps extends BaseProps {
  type?: "button" | "submit" | "reset";
  /** A returned Promise keeps the button pending (spinner, presses ignored) until it settles. */
  onClick?: () => unknown;
  disabled?: boolean;
  ref?: (element: HTMLButtonElement) => void;
}

interface LinkProps extends BaseProps {
  to: TanstackLinkProps["to"];
  ref?: (element: HTMLAnchorElement) => void;
}

interface BaseProps extends VariantProps<typeof buttonVariants> {
  children: JSX.Element;
  class?: string;
  loading?: boolean;
}

export const buttonVariants = cva({
  base: "inline-grid cursor-pointer items-center rounded-[12px] font-bold transition-[scale,background-color,color,opacity] select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50",
  variants: {
    intent: {
      /** Quiet secondary action on the dark background. */
      primary: "bg-white/10 text-white hover:bg-white/15",
      /** The screen's main action, in the section's colours. */
      gradient: "gradient-accent text-white hover:opacity-90",
      danger: "bg-red-500 text-white hover:bg-red-600",
      white: "bg-white text-slate-900 hover:bg-slate-100",
      /** No fill until hovered, e.g. a way elsewhere under a sheet's content. */
      ghost: "text-white/70 hover:bg-white/8 hover:text-white",
    },
    size: {
      /** 48px: forms, dialogs, a screen's actions. */
      default: "h-12 px-6",
      /** 40px: several side by side, or inside a row or card (queue approvals, playlist controls). */
      compact: "h-10 px-4 text-sm",
    },
  },
  defaultVariants: {
    intent: "primary",
    size: "default",
  },
});

export default function Button(props: ButtonProps | LinkProps) {
  const classes = () => cn(buttonVariants({ intent: props.intent, size: props.size }), props.class);

  // oxlint-disable-next-line solid/components-return-once
  return "to" in props ? (
    <Link to={props.to} class={classes()} ref={props.ref}>
      <ButtonContent loading={props.loading}>{props.children}</ButtonContent>
    </Link>
  ) : (
    <UiButton
      type={props.type || "button"}
      onClick={() => props.onClick?.()}
      class={classes()}
      disabled={props.disabled}
      ref={props.ref}
    >
      {(state) => <ButtonContent loading={props.loading || state.pending}>{props.children}</ButtonContent>}
    </UiButton>
  );
}

function ButtonContent(props: { children: JSX.Element; loading?: boolean }) {
  return (
    <>
      <span class={cn("col-start-1 row-start-1 flex items-center justify-center gap-2", props.loading && "opacity-0")}>
        {props.children}
      </span>
      <Show when={props.loading}>
        <div class="col-start-1 row-start-1 flex items-center justify-center">
          <LoaderCircle class="animate-spin" />
        </div>
      </Show>
    </>
  );
}
