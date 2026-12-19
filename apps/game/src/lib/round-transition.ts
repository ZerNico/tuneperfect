import { effectsEnabledNow } from "~/lib/fx";

/** Only pair the same artwork. A medley, a rescan or a different selection may give us a different cover. */
export const coverTransition = (url: string | null | undefined) => (url ? CSS.escape(`art-${url}`) : "none");

export function roundTransition(from: string | undefined, to: string) {
  if (!effectsEnabledNow()) return ["fade"];
  const browser = (path?: string) => path === "/sing" || path === "/sing/" || path === "/sing/online";
  if (to === "/game/score") return ["results"];
  if (to === "/game" || to === "/game/") return ["artwork", "intro"];
  if (
    (browser(from) && to === "/sing/select") ||
    (browser(to) && (from === "/sing/select" || from === "/game/score"))
  ) {
    return ["artwork"];
  }
  return ["fade"];
}
