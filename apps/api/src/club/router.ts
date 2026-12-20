import { os } from "@orpc/server";
import * as v from "valibot";

import { requireUser } from "../auth/middleware";
import { base } from "../base";
import { UsernameSchema } from "../user/models";
import { changeMembership } from "./membership";
import { ClubMemberRoleSchema, ClubNameSchema } from "./models";
import { clubService } from "./service";

export const clubRouter = os.prefix("/clubs").router({
  createClub: base
    .use(requireUser)
    .input(
      v.object({
        name: ClubNameSchema,
      }),
    )
    .handler(async ({ input, context }) => {
      const club = await clubService.createClub(input.name, context.payload.sub);

      return {
        clubId: club.id,
      };
    }),

  getClub: base
    .errors({
      NOT_FOUND: { status: 404 },
      FORBIDDEN: { status: 403 },
    })
    .use(requireUser)
    .input(v.object({ clubId: v.pipe(v.string(), v.uuid()) }))
    .handler(async ({ input, context, errors }) => {
      const club = await clubService.getClub(input.clubId);

      if (!club) {
        throw errors.NOT_FOUND({ message: "Club not found" });
      }

      const isMember = club.members.some((member) => member.userId === context.payload.sub);

      if (!isMember) {
        throw errors.FORBIDDEN({ message: "You don't have permission to view this club" });
      }

      return club;
    }),

  updateClub: base
    .errors({
      NOT_FOUND: { status: 404 },
      FORBIDDEN: { status: 403 },
    })
    .use(requireUser)
    .input(
      v.object({
        clubId: v.pipe(v.string(), v.uuid()),
        name: ClubNameSchema,
      }),
    )
    .handler(async ({ input, context, errors }) => {
      const club = await clubService.getClub(input.clubId);

      if (!club) {
        throw errors.NOT_FOUND({ message: "Club not found" });
      }

      const member = club.members.find((m) => m.userId === context.payload.sub);
      if (!clubService.isOwnerOrAdmin(member)) {
        throw errors.FORBIDDEN({ message: "You don't have permission to update this club" });
      }

      const updatedClub = await clubService.updateClub(input.clubId, {
        name: input.name,
      });

      return updatedClub;
    }),

  getUserClubs: base.use(requireUser).handler(async ({ context }) => {
    return await clubService.getUserClubs(context.payload.sub);
  }),

  invite: base
    .errors({
      USER_NOT_FOUND: { status: 400 },
      CLUB_NOT_FOUND: { status: 400 },
      FORBIDDEN: { status: 403 },
      ALREADY_MEMBER: { status: 400 },
      ALREADY_INVITED: { status: 400 },
    })
    .use(requireUser)
    .input(
      v.object({
        clubId: v.pipe(v.string(), v.uuid()),
        username: UsernameSchema,
      }),
    )
    .handler(async ({ input, context, errors }) => {
      const club = await clubService.getClub(input.clubId);
      if (!club) {
        throw errors.CLUB_NOT_FOUND({ message: "Club not found" });
      }

      const member = club.members.find((m) => m.userId === context.payload.sub);
      if (!clubService.isOwnerOrAdmin(member)) {
        throw errors.FORBIDDEN({ message: "You don't have permission to invite users to this club" });
      }

      try {
        await clubService.inviteUserToClub(input.clubId, context.payload.sub, input.username);
      } catch (error) {
        if (error instanceof Error) {
          if (error.message === "User not found") {
            throw errors.USER_NOT_FOUND({ message: "User not found" });
          }
          if (error.message === "User is already a member of this club") {
            throw errors.ALREADY_MEMBER({ message: "User is already a member of this club" });
          }
          if (error.message === "User has a pending invite for this club") {
            throw errors.ALREADY_INVITED({ message: "User has a pending invite for this club" });
          }
        }
        throw error;
      }
    }),

  getUserInvites: base.use(requireUser).handler(async ({ context }) => {
    return await clubService.getUserInvites(context.payload.sub);
  }),

  acceptInvite: base
    .use(requireUser)
    .input(v.object({ clubId: v.pipe(v.string(), v.uuid()) }))
    .errors({
      NOT_FOUND: {
        status: 404,
      },
    })
    .handler(async ({ context, errors, input }) => {
      try {
        await clubService.acceptInvite(input.clubId, context.payload.sub);
      } catch (error) {
        if (error instanceof Error && error.message === "Invite not found") {
          throw errors.NOT_FOUND({ message: "Invite not found" });
        }
        throw error;
      }
    }),

  declineInvite: base
    .use(requireUser)
    .input(v.object({ clubId: v.pipe(v.string(), v.uuid()) }))
    .handler(async ({ context, input }) => {
      await clubService.declineInvite(input.clubId, context.payload.sub);
    }),

  removeMember: base
    .use(requireUser)
    .input(v.object({ clubId: v.pipe(v.string(), v.uuid()), userId: v.pipe(v.string(), v.uuid()) }))
    .errors({ NOT_FOUND: { status: 404 }, FORBIDDEN: { status: 403 } })
    .handler(async ({ context, errors, input }) => {
      const failure = await changeMembership(context.db, input.clubId, context.payload.sub, {
        type: "remove",
        userId: input.userId,
      });
      if (failure) throw errors[failure.code]({ message: failure.message });
    }),

  transferOwnership: base
    .use(requireUser)
    .input(v.object({ clubId: v.pipe(v.string(), v.uuid()), userId: v.pipe(v.string(), v.uuid()) }))
    .errors({ NOT_FOUND: { status: 404 }, FORBIDDEN: { status: 403 } })
    .handler(async ({ context, errors, input }) => {
      const failure = await changeMembership(context.db, input.clubId, context.payload.sub, {
        type: "transfer",
        userId: input.userId,
      });
      if (failure) throw errors[failure.code]({ message: failure.message });
    }),

  leaveClub: base
    .use(requireUser)
    .input(v.object({ clubId: v.pipe(v.string(), v.uuid()) }))
    .errors({ NOT_FOUND: { status: 404 }, FORBIDDEN: { status: 403 } })
    .handler(async ({ context, errors, input }) => {
      const failure = await changeMembership(context.db, input.clubId, context.payload.sub, { type: "leave" });
      if (failure) throw errors[failure.code]({ message: failure.message });
    }),

  deleteClub: base
    .use(requireUser)
    .input(v.object({ clubId: v.pipe(v.string(), v.uuid()) }))
    .errors({ NOT_FOUND: { status: 404 }, FORBIDDEN: { status: 403 } })
    .handler(async ({ context, errors, input }) => {
      const failure = await changeMembership(context.db, input.clubId, context.payload.sub, { type: "delete" });
      if (failure) throw errors[failure.code]({ message: failure.message });
    }),

  changeRole: base
    .use(requireUser)
    .input(
      v.object({
        clubId: v.pipe(v.string(), v.uuid()),
        userId: v.pipe(v.string(), v.uuid()),
        role: ClubMemberRoleSchema,
      }),
    )
    .errors({ NOT_FOUND: { status: 404 }, FORBIDDEN: { status: 403 } })
    .handler(async ({ context, errors, input }) => {
      const failure = await changeMembership(context.db, input.clubId, context.payload.sub, {
        type: "role",
        userId: input.userId,
        role: input.role,
      });
      if (failure) throw errors[failure.code]({ message: failure.message });
    }),
});
