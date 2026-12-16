import { Match, Switch } from "solid-js";
import IconLB from "~icons/sing/gamepad-lb";
import IconRB from "~icons/sing/gamepad-rb";
import IconRT from "~icons/sing/gamepad-rt";
import IconSelect from "~icons/sing/gamepad-select";
import IconX from "~icons/sing/gamepad-x";
import IconY from "~icons/sing/gamepad-y";

import { keyMode } from "~/hooks/navigation";

const keys = {
  library: "L",
  favorite: "F",
  queue: "Q",
  upNext: "U",
  search: "S",
  filter: "T",
  random: "R",
};

export function SongShortcut(props: { action: keyof typeof keys }) {
  return (
    <Switch>
      <Match when={keyMode() === "keyboard"}>
        <span class="inline-grid h-[1.14cqw] min-w-[1.14cqw] place-items-center rounded-[0.3cqw] bg-white/90 px-[0.22cqw] text-sm font-black text-slate-900">
          {keys[props.action]}
        </span>
      </Match>
      <Match when={props.action === "favorite"}>
        <span class="inline-grid size-[1.5cqw] place-items-center rounded-full bg-white/90 text-sm leading-none font-black text-slate-900">
          R3
        </span>
      </Match>
      {/* Swapped on this screen, see the song browser. */}
      <Match when={props.action === "search"}>
        <IconSelect />
      </Match>
      <Match when={props.action === "filter"}>
        <IconY />
      </Match>
      <Match when={props.action === "random"}>
        <IconX />
      </Match>
      <Match when={props.action === "library"}>
        <IconLB />
      </Match>
      <Match when={props.action === "upNext"}>
        <IconRB />
      </Match>
      <Match when={props.action === "queue"}>
        <IconRT />
      </Match>
    </Switch>
  );
}
