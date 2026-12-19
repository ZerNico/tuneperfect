import type { JSX } from "@solidjs/web";
import { createEffect, createSignal, type Ref, Show } from "solid-js";
import IconSpinner from "~icons/ph/spinner-gap-bold";

import { useNavigation } from "~/hooks/navigation";
import { type ClassValue, cn } from "~/lib/cn";

import Plate from "./plate";

interface ButtonProps {
  selected?: boolean;
  gradient?: string;
  children?: JSX.Element;
  class?: ClassValue;
  onClick?: () => void;
  onMouseEnter?: () => void;
  loading?: boolean;
  /** "sm": a shorter button with smaller text, e.g. in a footer next to key hints. */
  size?: "md" | "sm";
  layer?: number;
  ref?: Ref<HTMLButtonElement>;
}

export default function Button(props: ButtonProps) {
  const [pressed, setPressed] = createSignal(false);
  // Its confirm stops listening when deselected, so the release won't reach it.
  createEffect(
    () => !!props.selected,
    (selected) => {
      if (!selected) setPressed(false);
    },
  );

  useNavigation(() => ({
    layer: props.layer,
    // Only the selected button takes confirm.
    actions: {
      confirm: props.selected
        ? {
            down: () => setPressed(true),
            up: () => {
              setPressed(false);
              if (props.selected && !props.loading) props.onClick?.();
            },
            cancel: () => setPressed(false),
          }
        : null,
    },
  }));

  return (
    <Plate
      as="button"
      ref={props.ref as Ref<HTMLElement>}
      class={cn(props.size === "sm" && "h-12", props.class)}
      selected={props.selected}
      pressed={pressed() && props.selected}
      gradient={props.gradient}
      // Small buttons sit in rows next to each other: no ▶ marker overlapping the neighbour.
      size={props.size}
      disabled={props.loading}
      onClick={() => props.onClick?.()}
      onMouseEnter={() => props.onMouseEnter?.()}
      contentClass={[
        "flex items-center justify-center gap-3 text-center font-bold",
        props.size === "sm" ? "text-base" : "text-xl",
      ]}
    >
      <Show when={!props.loading} fallback={<IconSpinner class="animate-spin text-2xl" />}>
        {props.children}
      </Show>
    </Plate>
  );
}
