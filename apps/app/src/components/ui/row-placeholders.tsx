import { For, Show } from "solid-js";

/**
 * Pulsing stand-ins for song rows while they load. Bare rows for a list that has its own column; `list` wraps them in
 * one (a list's whole placeholder).
 */
export default function RowPlaceholders(props: { count: number; list?: boolean }) {
  const rows = () => (
    <For each={Array.from({ length: props.count })}>
      {() => <div class="h-16 animate-pulse rounded-[12px] bg-white/6" />}
    </For>
  );
  return (
    <Show when={props.list} fallback={rows()}>
      <div class="flex flex-col gap-1">{rows()}</div>
    </Show>
  );
}
