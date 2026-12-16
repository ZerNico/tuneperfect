import type { JSX } from "@solidjs/web";
import { type Ref, Show } from "solid-js";
import IconCaretRight from "~icons/ph/caret-right-fill";

import { type ClassValue, cn } from "~/lib/cn";

import Panel from "./panel";

export interface PlateProps {
  selected?: boolean;
  /** Mode gradient class shown while selected, e.g. "gradient-settings". */
  gradient?: string;
  /** Pressed state (confirm held down). */
  pressed?: boolean;
  /** "sm" for compact rows inside popups and panels (no side marker). */
  size?: "md" | "sm";
  class?: ClassValue;
  /** Classes for the content wrapper. */
  contentClass?: ClassValue;
  as?: "div" | "button";
  ref?: Ref<HTMLElement>;
  children?: JSX.Element;
  onClick?: () => void;
  onMouseEnter?: () => void;
  /** Keep keyboard focus when a popup opens underneath a stationary pointer. */
  onHoverMove?: () => void;
  disabled?: boolean;
}

/**
 * The surface behind every interactive row and button: a faint plate when idle, the mode
 * gradient with a ▶ marker and a soft glow of the gradient behind it when selected.
 * Lists that draw one glow behind all their rows (see `Menu`) hide the per-plate glow
 * through its `plate-glow` class.
 */
export default function Plate(props: PlateProps) {
  const rounding = () => (props.size === "sm" ? "rounded-[0.6cqw]" : "rounded-[0.8cqw]");

  return (
    <Panel
      as={props.as}
      ref={props.ref}
      type={props.as === "button" ? "button" : undefined}
      disabled={props.disabled}
      onClick={() => props.onClick?.()}
      onMouseEnter={() => props.onMouseEnter?.()}
      onPointerMove={(event) => {
        if (event.movementX || event.movementY) props.onHoverMove?.();
      }}
      class={cn(
        "shrink-0 cursor-pointer text-left transition-[scale] duration-150 ease-out",
        props.size === "sm" ? "h-11 text-sm" : "h-16",
        // Mouse press; a held confirm key presses via `pressed`.
        props.as === "button" && "active:scale-95",
        { "scale-[1.015]": props.selected && !props.pressed, "scale-95": props.pressed },
        props.class,
      )}
      surface={[rounding(), "bg-white/6"]}
      surfaceContent={
        <span
          class={cn(
            "absolute inset-0 bg-linear-to-r transition-opacity duration-150",
            rounding(),
            props.gradient ?? "gradient-settings",
            { "opacity-0": !props.selected },
          )}
        />
      }
    >
      <span
        aria-hidden="true"
        class={cn(
          "plate-glow pointer-events-none absolute inset-x-[6%] inset-y-[15%] -z-20 bg-linear-to-r opacity-0 blur-[1cqw] transition-opacity duration-200",
          props.gradient ?? "gradient-settings",
          { "opacity-30": props.selected },
        )}
      />
      <Show when={props.selected && props.size !== "sm"}>
        <div class="absolute top-1/2 -left-8 -translate-y-1/2">
          <IconCaretRight class="animate-pop-in text-2xl drop-shadow-md" />
        </div>
      </Show>
      <div class={cn("relative h-full", props.contentClass)}>{props.children}</div>
    </Panel>
  );
}
