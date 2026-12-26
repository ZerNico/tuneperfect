import { db } from "../lib/db";
import { init, type ORPCContext } from "../lib/orpc";
import { authService } from "./service";

export const requireUser = init
  .errors({
    UNAUTHORIZED: {
      status: 401,
    },
  })
  .middleware(async ({ context, next, errors }) => {
    const accessToken = context.cookies?.get("access_token");

    if (!accessToken) {
      throw errors.UNAUTHORIZED();
    }

    const payload = await authService.verifyAccessToken(accessToken);

    if (!payload) {
      throw errors.UNAUTHORIZED();
    }

    return next({
      context: {
        payload,
      },
    });
  });

/** After `requireUser`. Asks the database every time, so taking the role away works at once. Everyone else sees nothing here. */
export const requireAdmin = init
  .$context<ORPCContext & { payload: { sub: string } }>()
  .errors({ NOT_FOUND: { status: 404 } })
  .middleware(async ({ context, next, errors }) => {
    const user = await db.query.users.findFirst({ where: { id: context.payload.sub }, columns: { role: true } });
    if (user?.role !== "admin") throw errors.NOT_FOUND();
    return next();
  });
