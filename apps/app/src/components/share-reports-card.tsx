import { Show } from "solid-js";

import Button from "~/components/ui/button";
import { t } from "~/lib/i18n";
import { setSharing, sharing } from "~/lib/reports";

/** Asked once, in the lobby and without getting in the way of picking a song. */
export default function ShareReportsCard() {
  return (
    <Show when={sharing() === null}>
      <section class="flex flex-col gap-3 rounded-[14px] bg-white/7 p-4">
        <div class="flex flex-col gap-1">
          <h2 class="text-[17px] font-bold">{t("shareReports.title")}</h2>
          <p class="text-sm text-white/60">{t("shareReports.what")}</p>
        </div>
        <div class="grid grid-cols-2 gap-2">
          <Button size="compact" onClick={() => setSharing(false)}>
            {t("shareReports.no")}
          </Button>
          <Button size="compact" onClick={() => setSharing(true)}>
            {t("shareReports.yes")}
          </Button>
        </div>
      </section>
    </Show>
  );
}
