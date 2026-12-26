import type { ErrorComponentProps } from "@tanstack/solid-router";
import { createEffect } from "solid-js";
import IconWarning from "~icons/ph/warning-bold";

import { ConnectionState } from "~/components/connection-state";
import Button from "~/components/ui/button";
import { t } from "~/lib/i18n";
import { report } from "~/lib/reports";

/** A page that broke. The navigation around it stays. */
export default function ErrorScreen(props: ErrorComponentProps) {
  createEffect(
    () => props.error,
    (error) => {
      console.error(error);
      report("screen.failed", error);
    },
  );

  return (
    <main class="flex grow items-center justify-center px-6">
      <ConnectionState
        icon={IconWarning}
        failed
        title={t("error.screenFailed")}
        action={
          <Button intent="gradient" class="w-full" onClick={() => props.reset()}>
            {t("error.retry")}
          </Button>
        }
      />
    </main>
  );
}
