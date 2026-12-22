import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, createSignal, For, Match, onSettled, Show, Switch, untrack } from "solid-js";

import { createListNavigation } from "~/hooks/list-navigation";
import { type ClassValue, cn } from "~/lib/cn";
import { playSound } from "~/lib/sound";

import Button from "./ui/button";
import Input from "./ui/input";
import Select from "./ui/select";
import Slider from "./ui/slider";

/** A value picked with left/right from a fixed list of options. */
interface SelectItem<T extends string | number> {
  type: "select";
  label: string;
  value: () => T | null;
  onChange: (value: T) => void;
  /** A function when the options depend on other state (e.g. a device's channels). */
  options: T[] | (() => T[]);
  renderValue?: (value: T | null) => JSX.Element;
}

const resolveOptions = <T,>(options: T[] | (() => T[])) => (typeof options === "function" ? options() : options);

/** Builds a select item; keeps the value type for `value`, `onChange` and `renderValue`. */
export function select<T extends string | number>(item: Omit<SelectItem<T>, "type">): MenuItem {
  // Widening T is safe here: the Select only ever hands back values taken from `options`.
  return { type: "select", ...item } as unknown as MenuItem;
}

export type MenuItem =
  | {
      type: "slider";
      label: string;
      value: () => number;
      min: number;
      max: number;
      step: number;
      onInput: (value: number) => void;
      renderValue?: (value: number) => JSX.Element;
    }
  | {
      type: "button";
      label: string | JSX.Element;
      action?: () => void;
    }
  | SelectItem<string | number>
  | {
      type: "input";
      label: string;
      value: () => string;
      onInput: (value: string) => void;
      placeholder?: string;
      maxLength?: number;
      inputType?: "text" | "password";
    }
  | {
      type: "custom";
      interactive?: boolean;
      render: (context: { selected: () => boolean; gradient: () => string }) => JSX.Element;
    };

export interface MenuProps {
  items: MenuItem[];
  onBack?: () => void;
  gradient?: "gradient-settings" | "gradient-lobby" | "gradient-sing" | "gradient-party";
  layer?: number;
  class?: ClassValue;
  /** Item to start on (e.g. the current choice). Applied once it exists, since items may load later. */
  initialIndex?: number;
  /** Hands out a function that moves the selection to an item, for screens where one step leads to the next. */
  selectRef?: (select: (index: number) => void) => void;
}

/** The item as its specific type if it has that type (narrows for `<Match>`). */
const ofType = <K extends MenuItem["type"]>(item: MenuItem, type: K) =>
  item.type === type ? (item as Extract<MenuItem, { type: K }>) : undefined;

export default function Menu(props: MenuProps) {
  // Only interactive items take part in navigation; positions count those.
  const interactiveIndices = createMemo(() =>
    props.items.flatMap((item, index) => (item.type !== "custom" || item.interactive !== false ? [index] : [])),
  );
  const positions = createMemo(() => new Map(interactiveIndices().map((index, position) => [index, position])));
  /** The item's position among the interactive items, -1 if it isn't one. */
  const positionOf = (index: number) => positions().get(index) ?? -1;

  const list = createListNavigation({
    get count() {
      return interactiveIndices().length;
    },
    get layer() {
      return props.layer;
    },
    get actions() {
      const onBack = props.onBack;
      return onBack
        ? {
            back: () => {
              onBack();
              playSound("confirm");
            },
          }
        : {};
    },
  });

  const selectedIndex = createMemo(() => interactiveIndices()[list.position()] ?? 0);

  // One glow behind all rows that follows the selection, so it lights up from behind the
  // neighbouring rows instead of lying on top of some of them (the plates' own glow is hidden).
  let rows: HTMLDivElement | undefined;
  const [glowBox, setGlowBox] = createSignal<{ top: number; left: number; width: number; height: number }>();
  const placeGlow = () => {
    const item = props.items[selectedIndex()];
    const row = rows?.children[selectedIndex()] as HTMLElement | undefined;
    if (!item || item.type === "custom" || !row) return setGlowBox(undefined);
    setGlowBox({ top: row.offsetTop, left: row.offsetLeft, width: row.offsetWidth, height: row.offsetHeight });
  };
  // After the update: the rows have to be in place to be measured.
  createEffect(
    () => [selectedIndex(), props.items],
    () => {
      queueMicrotask(placeGlow);
    },
  );
  onSettled(() => {
    const observer = new ResizeObserver(placeGlow);
    if (rows) observer.observe(rows);
    return () => observer.disconnect();
  });
  const select = (index: number) => list.set(Math.max(0, positionOf(index)));

  untrack(() => props.selectRef)?.((index) =>
    list.select(
      Math.max(
        0,
        untrack(() => positionOf(index)),
      ),
    ),
  );

  // Jump to the initial item once, as soon as it's there (items may arrive after a query).
  let startApplied = false;
  createEffect(
    () => {
      const start = props.initialIndex;
      return start !== undefined && start < props.items.length ? positionOf(start) : undefined;
    },
    (start) => {
      if (startApplied || start === undefined) return;
      startApplied = true;
      list.select(Math.max(0, start), "instant");
    },
  );

  return (
    <div class={cn("flex h-full max-h-full w-full grow flex-col", props.class)}>
      <div class="styled-scrollbars scroll-fade flex min-h-0 grow flex-col overflow-y-auto">
        {/* Side padding leaves room for the selection marker. */}
        <div
          ref={rows}
          class="relative isolate m-auto flex w-full max-w-280 shrink-0 flex-col gap-2.5 px-12 py-[2cqw] [&_.plate-glow]:hidden"
        >
          {/* By position, not identity: menus that rebuild their items on every change keep their rows
              (and their state and animations) instead of recreating them. */}
          <For keyed={false} each={props.items}>
            {(item, index) => {
              // One memo per row instead of comparing every row's index on each move.
              const selected = createMemo(() => selectedIndex() === index);
              return (
                <Switch>
                  <Match when={ofType(item(), "button")}>
                    {(item) => (
                      <Button
                        ref={list.itemRef(() => positionOf(index))}
                        class="shrink-0"
                        layer={props.layer}
                        gradient={props.gradient || "gradient-settings"}
                        selected={selected()}
                        onClick={() => {
                          item().action?.();
                          playSound("confirm");
                        }}
                        onMouseEnter={() => select(index)}
                      >
                        {item().label}
                      </Button>
                    )}
                  </Match>
                  <Match when={ofType(item(), "input")}>
                    {(item) => (
                      <Input
                        ref={list.itemRef(() => positionOf(index))}
                        class="shrink-0"
                        layer={props.layer}
                        gradient={props.gradient || "gradient-settings"}
                        label={item().label}
                        value={item().value()}
                        placeholder={item().placeholder}
                        onValue={(value) => item().onInput(value)}
                        selected={selected()}
                        onMouseEnter={() => select(index)}
                        maxLength={item().maxLength}
                        type={item().inputType}
                      />
                    )}
                  </Match>
                  <Match when={ofType(item(), "select")}>
                    {(item) => (
                      <Select
                        ref={list.itemRef(() => positionOf(index))}
                        class="shrink-0"
                        layer={props.layer}
                        gradient={props.gradient || "gradient-settings"}
                        label={item().label}
                        value={item().value()}
                        onChange={(value) => {
                          item().onChange(value);
                          playSound("select");
                        }}
                        options={resolveOptions(item().options)}
                        selected={selected()}
                        onMouseEnter={() => select(index)}
                        renderValue={item().renderValue}
                      />
                    )}
                  </Match>
                  <Match when={ofType(item(), "slider")}>
                    {(item) => (
                      <Slider
                        ref={list.itemRef(() => positionOf(index))}
                        class="shrink-0"
                        layer={props.layer}
                        gradient={props.gradient || "gradient-settings"}
                        label={item().label}
                        value={item().value()}
                        min={item().min}
                        max={item().max}
                        step={item().step}
                        onInput={(value) => {
                          item().onInput(value);
                        }}
                        selected={selected()}
                        onMouseEnter={() => select(index)}
                        renderValue={item().renderValue}
                      />
                    )}
                  </Match>
                  <Match when={ofType(item(), "custom")}>
                    {(item) => (
                      <div
                        ref={list.itemRef(() => positionOf(index))}
                        class="shrink-0"
                        onMouseEnter={() => (item().interactive !== false ? select(index) : undefined)}
                      >
                        {item().render({
                          selected,
                          gradient: () => props.gradient || "gradient-settings",
                        })}
                      </div>
                    )}
                  </Match>
                </Switch>
              );
            }}
          </For>
          <Show when={glowBox()}>
            {(box) => (
              <div
                aria-hidden="true"
                class="pointer-events-none absolute -z-10 opacity-30 blur-[1cqw]"
                style={{
                  top: `${box().top + box().height * 0.15}px`,
                  left: `${box().left + box().width * 0.06}px`,
                  width: `${box().width * 0.88}px`,
                  height: `${box().height * 0.8}px`,
                }}
              >
                {/* Jumps with the selection and fades in there; sliding made it trail behind fast moves. */}
                <Show when={selectedIndex() + 1} keyed>
                  <div class={["size-full animate-glow-in bg-linear-to-r", props.gradient || "gradient-settings"]} />
                </Show>
              </div>
            )}
          </Show>
        </div>
      </div>
    </div>
  );
}
