import { os } from "@orpc/server";
import * as v from "valibot";

import { requireAdmin, requireUser } from "../auth/middleware";
import { base } from "../base";
import { getClientIp, rateLimitSubject, withinLimit } from "../lib/orpc/rate-limit";
import { ErrorStatusSchema, GameErrorSchema } from "./models";
import { telemetryService } from "./service";

const DAY_MS = 24 * 60 * 60 * 1000;
/** The same error is only sent once per start, so this is a lot for one home. */
const REPORTS_PER_CONNECTION = 200;
const REPORTS_FOR_EVERYONE = 5000;

export const telemetryRouter = os.router({
  /** Anyone can call this, the game's code is public. The limits keep made-up reports from doing harm. */
  reportError: base
    .meta({ rateLimit: { limit: 30, windowMs: 1000 * 60 * 5 } })
    .input(GameErrorSchema)
    .handler(async ({ context, input, errors }) => {
      if (!(await telemetryService.isReleased(input.version))) return;

      const connection = rateLimitSubject(getClientIp(context.headers));
      const allowed =
        (await withinLimit(`errors:${connection}`, REPORTS_PER_CONNECTION, DAY_MS)) &&
        (await withinLimit("errors:all", REPORTS_FOR_EVERYONE, DAY_MS));
      if (!allowed) throw errors.RATE_LIMIT_EXCEEDED();

      await telemetryService.recordError({ ...input, source: "game" });
    }),
});

const admin = base.use(requireUser).use(requireAdmin);

export const adminRouter = os.router({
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
