import type { JSX } from "@solidjs/web";
import { Link, type LinkProps } from "@tanstack/solid-router";
import { Show } from "solid-js";
import IconCaretLeft from "~icons/ph/caret-left-bold";

import Tag from "./ui/tag";

interface PageHeaderProps {
  title: JSX.Element;
  /** White tag next to the title, e.g. the lobby code or a count. */
  tag?: JSX.Element;
  /** A line under the title: status, description. */
  subtitle?: JSX.Element;
  /**
   * A round back button before the title, to a page or (with `onClick`, for a view within the page) handled here.
   * `label` names it for screen readers.
   */
  back?: { to: LinkProps["to"]; label: string } | { onClick: () => void; label: string };
  /** Shown on the right, e.g. a refresh button. */
  action?: JSX.Element;
}

const BACK_CLASS =
  "flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-white/8 text-xl transition-colors hover:bg-white/12";

export default function PageHeader(props: PageHeaderProps) {
  return (
    <header class="flex flex-col gap-2 pt-2 pb-5">
      <div class="flex items-center gap-3">
        {/* Round like the game's back button; the label is for screen readers. */}
        <Show when={props.back && "to" in props.back ? props.back : undefined}>
          {(link) => (
            <Link to={link().to} aria-label={link().label} class={BACK_CLASS}>
              <IconCaretLeft />
            </Link>
          )}
        </Show>
        <Show when={props.back && "onClick" in props.back ? props.back : undefined}>
          {(button) => (
            <button type="button" aria-label={button().label} class={BACK_CLASS} onClick={() => button().onClick()}>
              <IconCaretLeft />
            </button>
          )}
        </Show>
        <h1 class="text-[34px] leading-none font-bold text-box-cap">{props.title}</h1>
        <Show when={props.tag}>
          <Tag class="text-[length:13px]">{props.tag}</Tag>
        </Show>
        <Show when={props.action}>
          <div class="ml-auto min-w-0">{props.action}</div>
        </Show>
      </div>
      <Show when={props.subtitle}>
        <div class="text-[15px] text-white/60">{props.subtitle}</div>
      </Show>
    </header>
  );
}
