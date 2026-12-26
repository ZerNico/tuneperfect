import { t } from "~/lib/i18n";

/** A newer API may count something this page has no name for yet. */
export function eventName(event: string) {
  const key = `admin.overview.events.${event.replace(".", "_")}`;
  return t(key as "admin.overview.events.songs_local") || event;
}
