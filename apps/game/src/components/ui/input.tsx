import { createEffect, createMemo, createSignal, type Ref, Show } from "solid-js";

import { keyMode, NavigationGate, useNavigation } from "~/hooks/navigation";
import { type ClassValue, cn } from "~/lib/cn";
import { effectsEnabled } from "~/lib/fx";
import { createPresence } from "~/lib/presence";
import { useRemoteExtras } from "~/lib/remote";

import MenuRow from "./menu-row";
import { VirtualKeyboard } from "./virtual-keyboard";

interface InputProps {
  value?: string;
  placeholder?: string;
  /** Typed here, or on a phone with full control while this field is selected. */
  onValue?: (value: string) => void;
  onFocus?: () => void;
  onBlur?: () => void;
  class?: ClassValue;
  ref?: Ref<HTMLInputElement>;
  selected?: boolean;
  layer?: number;
  label?: string;
  gradient?: string;
  onMouseEnter?: () => void;
  maxLength?: number;
  type?: "text" | "password";
}

export default function Input(props: InputProps) {
  const layer = () => props.layer || 0;

  const [focused, setFocused] = createSignal(false);
  let inputRef!: HTMLInputElement;

  const handleFocus = () => {
    setFocused(true);
    props.onFocus?.();
  };

  const handleBlur = () => {
    setFocused(false);
    props.onBlur?.();
  };

  const showVirtualKeyboard = () => keyMode() === "gamepad" && focused();

  useNavigation(() => ({
    layer: layer(),
    enabled: props.selected,
    actions: { confirm: { up: () => inputRef.focus() } },
  }));

  // Its own registration, so what's typed on a phone can't end up in another field.
  useRemoteExtras({
    // The virtual keyboard listens one layer up while it's open.
    get layer() {
      return showVirtualKeyboard() ? layer() + 1 : layer();
    },
    text: () => {
      const set = props.onValue;
      if (!props.selected || !set) return null;
      return {
        label: props.label || props.placeholder || "",
        value: props.value || "",
        maxLength: props.maxLength,
        secret: props.type === "password",
        set,
      };
    },
  });

  const selected = createMemo(() => !!props.selected);
  createEffect(selected, (isSelected) => {
    if (!isSelected) inputRef.blur();
  });

  createEffect(
    () => props.selected && keyMode() === "keyboard",
    (focus) => {
      if (focus) inputRef.focus();
    },
  );

  // Where the virtual keyboard goes: below the field, or above it if there's no room below.
  const keyboardPosition = createMemo(() => {
    if (!showVirtualKeyboard()) return null;
    const rect = inputRef.getBoundingClientRect();
    const keyboardHeight = 300;
    const gap = rect.height * 0.5;
    const spaceBelow = window.innerHeight - rect.bottom;
    const showAbove = spaceBelow < keyboardHeight + gap && rect.top > keyboardHeight + gap;
    return { top: showAbove ? rect.top - keyboardHeight - gap : rect.bottom + gap, left: rect.left };
  });
  const keyboard = createPresence(keyboardPosition, 200);

  return (
    <>
      <MenuRow
        class={props.class}
        selected={props.selected}
        gradient={props.gradient}
        label={props.label}
        onMouseEnter={() => props.onMouseEnter?.()}
      >
        <div class="w-full">
          <input
            ref={[
              props.ref,
              (el: HTMLInputElement) => {
                inputRef = el;
              },
            ]}
            type={props.type || "text"}
            value={props.value || ""}
            placeholder={props.placeholder}
            aria-label={props.label || props.placeholder}
            maxlength={props.maxLength}
            onInput={(event) => props.onValue?.(event.currentTarget.value)}
            onFocus={handleFocus}
            onBlur={handleBlur}
            class="w-full bg-transparent py-2 text-xl font-bold text-white placeholder:text-white/40 focus:outline-none"
          />
          <div class="h-1 w-full rounded-full bg-white/80" />
        </div>
      </MenuRow>

      <Show when={keyboard.value()}>
        {(position) => (
          <div
            class={cn("fixed z-50", {
              "transition-[opacity,translate] duration-200 ease-out starting:-translate-y-2.5 starting:opacity-0":
                effectsEnabled(),
              "pointer-events-none -translate-y-2.5 opacity-0": keyboard.leaving(),
              invisible: keyboard.leaving() && !effectsEnabled(),
            })}
            style={{ top: `${position().top}px`, left: `${position().left}px` }}
          >
            {/* Closing, it no longer takes input: the field's layer gets it back at once. */}
            <NavigationGate value={() => !keyboard.leaving()}>
              <VirtualKeyboard inputRef={inputRef} layer={layer() + 1} onClose={() => inputRef.blur()} />
            </NavigationGate>
          </div>
        )}
      </Show>
    </>
  );
}
