import { toast } from "@ui-sdk/solid/toast";

import { t } from "~/lib/i18n";

interface NotifyOptions {
  message?: string;
  intent?: "success" | "error" | "info" | "warning";
}

/** Shows a toast from anywhere; the title names the intent, like the game's notifications. */
export function notify(options: NotifyOptions = {}) {
  const intent = options.intent ?? "info";
  return toast[intent](t(`toast.${intent}`), { description: options.message || undefined });
}
