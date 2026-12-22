import { t } from "~/lib/i18n";
import { native } from "~/lib/native/client";
import { notify } from "~/lib/toast";

import { subscribeStream } from "./stream";

/**
 * Says on screen when one of a recording's microphones drops out and when it's back, until the returned function is
 * called. `names` are the microphones in the order they were started; `onChange` gets the positions missing now.
 */
export function watchMissingMics(names: readonly string[], onChange: (missing: readonly number[]) => void) {
  let known = new Set<string>();

  return subscribeStream(
    (signal) => native.recording.missing(undefined, { signal }),
    (missing) => {
      // By name: singers can share a device, which is one message.
      const now = new Set(missing.flatMap((position) => names[position] ?? []));
      for (const name of now) {
        if (known.has(name)) continue;
        notify({ message: t("game.microphone.lost", { name }), intent: "warning" });
      }
      for (const name of known) {
        if (now.has(name)) continue;
        notify({ message: t("game.microphone.back", { name }), intent: "success" });
      }
      known = now;
      onChange(missing);
    },
  );
}
