import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  createConfirm,
} from "@ui-sdk/solid/alert-dialog";

import { buttonVariants } from "~/components/ui/button";
import { t } from "~/lib/i18n";

interface ConfirmOptions {
  title: string;
  description: string;
  intent?: "delete" | "confirm";
  /** Label of the confirm button; "Confirm" by default. */
  confirmLabel?: string;
}

/**
 * Asks a question and resolves `true` once it's confirmed; Cancel, Escape and a newer question resolve `false`.
 * `<ConfirmDialog />` (in the root route) shows it.
 */
export const confirm = createConfirm<ConfirmOptions>();

export function ConfirmDialog() {
  return (
    <AlertDialog controller={confirm.controller}>
      <AlertDialogBackdrop class="fixed inset-0 bg-black/35 transition-opacity duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0" />
      <AlertDialogContent<ConfirmOptions> class="inset-0 m-auto flex h-fit w-[calc(100%-2rem)] max-w-md flex-col gap-4 rounded-[20px] surface-raised p-6 text-white transition-[opacity,scale] duration-200 outline-none data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0">
        {(state) => (
          <>
            <AlertDialogTitle class="text-xl font-bold">{state.payload?.title}</AlertDialogTitle>
            <AlertDialogDescription class="text-sm text-white/60">{state.payload?.description}</AlertDialogDescription>
            <div class="mt-2 grid grid-cols-2 gap-2">
              <AlertDialogClose class={buttonVariants()}>{t("common.cancel")}</AlertDialogClose>
              <AlertDialogClose
                value="confirm"
                class={buttonVariants({ intent: state.payload?.intent === "delete" ? "danger" : "gradient" })}
              >
                {state.payload?.confirmLabel ?? t("common.confirm")}
              </AlertDialogClose>
            </div>
          </>
        )}
      </AlertDialogContent>
    </AlertDialog>
  );
}
