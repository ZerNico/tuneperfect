import type { JsonStores } from "./store";

/**
 * Whether the player agreed to share errors and usage; `undefined` as long as they weren't asked. Asked from the very
 * first moment on, so it waits for `ready`: reading the settings before the Tauri version's were moved here would
 * remember that there are none, and the next change would overwrite the moved ones.
 */
export function createSharing(stores: JsonStores, ready: Promise<void>) {
  return async (): Promise<boolean | undefined> => {
    await ready;
    const settings = await stores.read("settings.json");
    const general = settings?.general as { shareReports?: unknown; forceOfflineMode?: unknown } | undefined;
    if (general?.forceOfflineMode === true) return false;
    return typeof general?.shareReports === "boolean" ? general.shareReports : undefined;
  };
}
