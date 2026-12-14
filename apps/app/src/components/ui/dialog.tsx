import type { JSX } from "@solidjs/web";
import {
  Dialog as UiDialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription as UiDialogDescription,
  DialogTitle,
} from "@ui-sdk/solid/dialog";
import IconX from "~icons/ph/x-bold";

import { cn } from "~/lib/cn";
import { t } from "~/lib/i18n";

interface DialogProps {
  title: string;
  children: JSX.Element;
  /** Open by default, so callers can mount it with `<Show>`; pass it to keep the dialog mounted and animate it. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onClose?: () => void;
  /**
   * "auto" (the default) slides up from the bottom on phones, in reach of the thumb, where it can be swiped away, and
   * is a centred dialog elsewhere. "dialog" stays centred, for content that's dragged itself (like the image crop).
   */
  presentation?: "dialog" | "auto";
  class?: string;
}

/**
 * A centred dialog, or a sheet on phones. It opens in the browser's top layer, above everything else on the page
 * (the mic overlay included). Its content scrolls when it's taller than the screen; the title stays.
 */
function DialogRoot(props: DialogProps) {
  return (
    <UiDialog
      open={props.open ?? true}
      presentation={props.presentation ?? "auto"}
      onOpenChange={(open) => {
        props.onOpenChange?.(open);
        if (!open) props.onClose?.();
      }}
    >
      <DialogBackdrop class="fixed inset-0 bg-black/35 transition-opacity duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0" />
      <DialogContent
        class={cn(
          "flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md flex-col rounded-[20px] surface-raised text-white outline-none",
          "data-[presentation=dialog]:inset-0 data-[presentation=dialog]:m-auto data-[presentation=dialog]:h-fit data-[presentation=dialog]:transition-[opacity,scale] data-[presentation=dialog]:duration-200",
          "data-[presentation=dialog]:data-ending-style:scale-95 data-[presentation=dialog]:data-ending-style:opacity-0",
          "data-[presentation=dialog]:data-starting-style:scale-95 data-[presentation=dialog]:data-starting-style:opacity-0",
          "data-[presentation=sheet]:max-h-[min(85dvh,var(--available-height))] data-[presentation=sheet]:w-full data-[presentation=sheet]:rounded-t-[24px] data-[presentation=sheet]:rounded-b-none",
          props.class,
        )}
      >
        <div class="flex shrink-0 items-center justify-between px-6 pt-5 pb-2">
          <DialogTitle class="text-xl font-bold">{props.title}</DialogTitle>
          <DialogClose
            aria-label={t("common.close")}
            class="flex size-9 cursor-pointer items-center justify-center rounded-[10px] text-white/70 transition-colors hover:bg-white/10 hover:text-white"
          >
            <IconX />
          </DialogClose>
        </div>
        <div class="flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain px-6 pt-2 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          {props.children}
        </div>
      </DialogContent>
    </UiDialog>
  );
}

function DialogDescription(props: { children: JSX.Element; class?: string }) {
  return <UiDialogDescription class={cn("text-sm text-white/60", props.class)}>{props.children}</UiDialogDescription>;
}

const Dialog = Object.assign(DialogRoot, {
  Description: DialogDescription,
});

export default Dialog;
