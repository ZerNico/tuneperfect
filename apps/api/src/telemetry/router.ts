import { os } from "@orpc/server";
import * as v from "valibot";

import { requireAdmin, requireUser } from "../auth/middleware";
import { base } from "../base";
import { getClientIp, rateLimitSubject, withinLimit } from "../lib/orpc/rate-limit";
import { originalFrames } from "./app-sources";
import { AppErrorSchema, ErrorStatusSchema, GameCountsSchema, GameErrorSchema, OverviewSchema } from "./models";
import { apiVersion, telemetryService } from "./service";

const DAY_MS = 24 * 60 * 60 * 1000;
/** The same error is only sent once per start, so this is a lot for one home. */
const REPORTS_PER_CONNECTION = 200;
const REPORTS_FOR_EVERYONE = 5000;
/** About one per song. Leaves room for a few games in one home and a very long party. */
const COUNTS_PER_CONNECTION = 1000;
const COUNTS_FOR_EVERYONE = 200_000;

/** Whether one more request today is fine. Without Redis nothing is. */
async function withinDay(kind: string, headers: Headers | undefined, perConnection: number, forEveryone: number) {
  const connection = rateLimitSubject(getClientIp(headers));
  return (
    (await withinLimit(`${kind}:${connection}`, perConnection, DAY_MS)) &&
    (await withinLimit(`${kind}:all`, forEveryone, DAY_MS))
  );
}

export const telemetryRouter = os.router({
  /** Anyone can call this, the game's code is public. The limits keep made-up reports from doing harm. */
  reportError: base
    .meta({ rateLimit: { limit: 30, windowMs: 1000 * 60 * 5 } })
    .input(GameErrorSchema)
    .handler(async ({ context, input, errors }) => {
      if (!(await telemetryService.isReleased(input.version))) return;

      const allowed = await withinDay("errors", context.headers, REPORTS_PER_CONNECTION, REPORTS_FOR_EVERYONE);
      if (!allowed) throw errors.RATE_LIMIT_EXCEEDED();

      await telemetryService.recordError({ ...input, source: "game" });
    }),

  /** From the phone app, which is always the version that was deployed with this API. */
  reportAppError: base
    .meta({ rateLimit: { limit: 30, windowMs: 1000 * 60 * 5 } })
    .input(AppErrorSchema)
    .handler(async ({ context, input, errors }) => {
      const allowed = await withinDay("app-errors", context.headers, REPORTS_PER_CONNECTION, REPORTS_FOR_EVERYONE);
      if (!allowed) throw errors.RATE_LIMIT_EXCEEDED();
      const frames = await originalFrames(input.frames);
      await telemetryService.recordError({ ...input, frames, source: "app", version: apiVersion });
    }),

  count: base
    .meta({ rateLimit: { limit: 60, windowMs: 1000 * 60 * 5 } })
    .input(GameCountsSchema)
    .handler(async ({ context, input, errors }) => {
      if (!(await telemetryService.isReleased(input.version))) return;
      const allowed = await withinDay("counts", context.headers, COUNTS_PER_CONNECTION, COUNTS_FOR_EVERYONE);
      if (!allowed) throw errors.RATE_LIMIT_EXCEEDED();
      await telemetryService.addCounts(input);
    }),
});

const admin = base.use(requireUser).use(requireAdmin);

export const adminRouter = os.router({
  overview: admin.input(OverviewSchema).handler(({ input }) => telemetryService.overview(input.from, input.to)),

  errors: admin.handler(() => telemetryService.listErrors()),

  errorDays: admin
    .input(v.object({ id: v.pipe(v.string(), v.uuid()) }))
    .handler(({ input }) => telemetryService.errorDays(input.id)),

  setErrorStatus: admin
    .errors({ NOT_FOUND: { status: 404 } })
    .input(v.object({ id: v.pipe(v.string(), v.uuid()), status: ErrorStatusSchema }))
    .handler(async ({ input, errors }) => {
      if (!(await telemetryService.setErrorStatus(input.id, input.status))) throw errors.NOT_FOUND();
    }),
});
