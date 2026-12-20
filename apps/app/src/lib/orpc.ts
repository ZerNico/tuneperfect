import { createTanstackQueryUtils } from "@orpc/tanstack-query";
import { joinURL } from "ufo";

import { config } from "./config";
import { createSessionClient } from "./session-client";

export const orpcClient = createSessionClient(joinURL(config.API_URL, "/rpc"), () => {
  window.dispatchEvent(new CustomEvent("session:expired"));
});
export const client = createTanstackQueryUtils(orpcClient);
