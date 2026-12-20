import { Dynamic, type JSX } from "@solidjs/web";
import { type Component, createEffect, For, Show } from "solid-js";

import Layout from "~/components/layout";
import TitleBar from "~/components/title-bar";
import Plate from "~/components/ui/plate";
import { VirtualKeyboard } from "~/components/ui/virtual-keyboard";
import { createListNavigation } from "~/hooks/list-navigation";
import { keyMode, topLayer } from "~/hooks/navigation";
import { cn } from "~/lib/cn";
import { popup } from "~/lib/popup";
import { useRemoteExtras } from "~/lib/remote";
import { playSound } from "~/lib/sound";

export function Dialog(props: { title: string; back: () => void; children: JSX.Element }) {
  return (
    <Layout intent="popup">
      <div class="flex min-h-0 grow items-center justify-center">
        <section data-popup-panel class="flex max-h-full w-[40cqw] flex-col gap-5 rounded-3xl glass p-7">
          <TitleBar title={props.title} onBack={props.back} />
          {props.children}
        </section>
      </div>
    </Layout>
  );
}

export interface Choice {
  id: string;
  label: string;
  hint?: string;
  icon?: Component<{ class?: string }>;
}

interface Choices {
  title: string;
  description?: string;
  items: Choice[];
  selected?: string;
}

export function choose(options: Choices) {
  const layer = topLayer() + 1;
  return popup.show<string>({
    backdrop: "panel",
    render: (resolve) => <ChoicesDialog {...options} layer={layer} resolve={resolve} />,
  });
}

function ChoicesDialog(props: Choices & { layer: number; resolve: (value: string | null) => void }) {
  const back = () => props.resolve(null);
  const activate = (index: number) => {
    playSound("confirm");
    props.resolve(props.items[index]?.id ?? null);
  };
  const list = createListNavigation({
    get count() {
      return props.items.length;
    },
    get layer() {
      return props.layer;
    },
    actions: { back },
    onActivate: activate,
  });
  createEffect(
    () => props.items.findIndex((item) => item.id === props.selected),
    (index) => {
      if (index >= 0) list.select(index, "instant");
    },
  );

  return (
    <Dialog title={props.title} back={back}>
      <Show when={props.description}>
        <p class="line-clamp-4 text-xl font-bold wrap-anywhere whitespace-pre-line text-white/80">
          {props.description}
        </p>
      </Show>
      <div class="styled-scrollbars -mx-2 flex min-h-0 flex-col gap-2 overflow-y-auto p-2">
        <For each={props.items}>
          {(item, index) => (
            <Plate
              as="button"
              size="sm"
              gradient="gradient-sing"
              ref={list.itemRef(index)}
              class="h-14"
              contentClass="flex items-center gap-4 px-5 text-xl font-bold"
              selected={list.isSelected(index())}
              pressed={list.isSelected(index()) && list.pressed()}
              onClick={() => activate(index())}
            >
              <span
                class="absolute inset-0"
                onPointerMove={(event) => {
                  if (event.movementX || event.movementY) list.set(index());
                }}
              />
              <Show when={item.icon}>{(icon) => <Dynamic component={icon()} class="shrink-0 text-2xl" />}</Show>
              <span class="grow truncate">{item.label}</span>
              <Show when={item.hint}>
                <span class="max-w-1/2 shrink-0 truncate text-base text-white/85">{item.hint}</span>
              </Show>
            </Plate>
          )}
        </For>
      </div>
    </Dialog>
  );
}

/** An unlabelled field with the pad directly below it. A full-control phone can edit the same draft. */
export function TextField(props: {
  active: boolean;
  layer: number;
  value: string;
  label: string;
  maxLength: number;
  onChange: (value: string) => void;
  onEdit: () => void;
  onDone: () => void;
}) {
  let input!: HTMLInputElement;
  const keyboard = () => props.active && keyMode() === "gamepad";
  createEffect(
    () => props.active,
    (active) => {
      if (active) input.focus();
      else input.blur();
    },
  );
  useRemoteExtras({
    get layer() {
      return props.layer + Number(keyboard());
    },
    text: () =>
      props.active ? { label: props.label, value: props.value, maxLength: props.maxLength, set: props.onChange } : null,
  });
  return (
    <div class="relative z-10">
      <input
        ref={input}
        type="text"
        placeholder={props.label}
        aria-label={props.label}
        maxlength={props.maxLength}
        class={cn("h-15 w-full rounded-xl bg-black/25 px-5 text-xl font-bold placeholder-white/55 outline-none", {
          "ring-2 ring-green-400 ring-inset": props.active,
        })}
        value={props.value}
        onInput={(event) => props.onChange(event.currentTarget.value)}
        onFocus={() => props.onEdit()}
      />
      <Show when={keyboard()}>
        <div class="absolute top-full left-0 mt-2">
          <VirtualKeyboard inputRef={input} layer={props.layer + 1} onClose={() => props.onDone()} />
        </div>
      </Show>
    </div>
  );
}
