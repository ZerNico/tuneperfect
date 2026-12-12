import type { JSX } from "@solidjs/web";
import { Dynamic } from "@solidjs/web";
import { omit, type Ref } from "solid-js";

import { cn } from "~/lib/cn";

/** What `cn` takes: a string, a `{ class: condition }` object, or an array of those. */
export type ClassValue = Parameters<typeof cn>[number];

export interface PanelProps {
  as?: "div" | "span" | "button";
  /** Classes for the panel itself: layout, padding, text. */
  class?: ClassValue;
  style?: JSX.CSSProperties;
  /** Classes for the surface behind the content: background, ring, shadow, rounding. */
  surface?: ClassValue;
  surfaceStyle?: JSX.CSSProperties;
  /** Drawn inside the surface (and clipped by it, with `overflow-hidden`), e.g. fills or gradient layers. */
  surfaceContent?: JSX.Element;
  ref?: Ref<HTMLElement>;
  type?: "button" | "submit";
  disabled?: boolean;
  title?: string;
  "aria-label"?: string;
  onClick?: (event: MouseEvent) => void;
  onMouseEnter?: (event: MouseEvent) => void;
  onMouseLeave?: (event: MouseEvent) => void;
  onPointerDown?: (event: PointerEvent) => void;
  children?: JSX.Element;
}

/**
 * A panel whose surface is its own layer behind the content. The surface can then carry
 * clipped fills and cross-fading gradients, while the panel itself stays free to scale or
 * animate, and content can overflow it (markers, stickers).
 */
export default function Panel(props: PanelProps) {
  const rest = omit(props, "as", "class", "surface", "surfaceStyle", "surfaceContent", "ref", "children");

  return (
    <Dynamic component={props.as ?? "div"} ref={props.ref} class={cn("relative isolate", props.class)} {...rest}>
      <span
        aria-hidden="true"
        class={cn("pointer-events-none absolute inset-0 -z-10 block", props.surface)}
        style={props.surfaceStyle}
      >
        {props.surfaceContent}
      </span>
      {props.children}
    </Dynamic>
  );
}
