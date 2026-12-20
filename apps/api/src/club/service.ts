import { and, eq } from "drizzle-orm";

import { db } from "../lib/db";
import * as schema from "../lib/db/schema";
import { publicUserColumns } from "../user/models";
import { userService } from "../user/service";
import { filterNullish } from "../utils/array";

export class ClubService {
  public async createClub(name: string, ownerId: string) {
    const club = await db.transaction(async (tx) => {
      const [newClub] = await tx
        .insert(schema.clubs)
        .values({
          name,
        })
        .returning();

      if (!newClub) {
        throw new Error("Failed to create club");
      }

      await tx.insert(schema.clubMembers).values({
        clubId: newClub.id,
        userId: ownerId,
        role: "owner",
      });

      return newClub;
    });

    return club;
  }

  public async getClub(clubId: string) {
    return await db.query.clubs.findFirst({
      where: {
        id: clubId,
      },
      with: {
        members: {
          with: {
            user: {
              columns: publicUserColumns,
            },
          },
        },
      },
    });
  }

  public async updateClub(clubId: string, data: { name: string }) {
    const [updatedClub] = await db.update(schema.clubs).set(data).where(eq(schema.clubs.id, clubId)).returning();

    return updatedClub;
  }

  public async getUserClubs(userId: string) {
    const memberships = await db.query.clubMembers.findMany({
      where: {
        userId: userId,
      },
      with: {
        club: {
          with: {
            members: {
              with: {
                user: {
                  columns: publicUserColumns,
                },
              },
            },
          },
        },
      },
    });

    return filterNullish(memberships.map((m) => m.club));
  }

  public async inviteUserToClub(clubId: string, inviterId: string, username: string) {
    const userToInvite = await userService.getUserByUsername(username);
    if (!userToInvite) return "USER_NOT_FOUND" as const;
    const inviteeId = userToInvite.id;
    const member = await db.query.clubMembers.findFirst({
      where: { clubId, userId: inviteeId },
      columns: { userId: true },
    });
    if (member) return "ALREADY_MEMBER" as const;

    // Let the composite key decide even when two admins invite the same person at once.
    const [invite] = await db
      .insert(schema.clubInvites)
      .values({ clubId, inviterId, inviteeId })
      .onConflictDoNothing()
      .returning({ id: schema.clubInvites.inviteeId });
    if (!invite) return "ALREADY_INVITED" as const;
  }

  public async getUserInvites(userId: string) {
    return await db.query.clubInvites.findMany({
      where: {
        inviteeId: userId,
      },
      with: {
        club: true,
        inviter: {
          columns: publicUserColumns,
        },
      },
    });
  }

  public async acceptInvite(clubId: string, userId: string) {
    return db.transaction(async (tx) => {
      const [invite] = await tx
        .delete(schema.clubInvites)
        .where(and(eq(schema.clubInvites.clubId, clubId), eq(schema.clubInvites.inviteeId, userId)))
        .returning({ id: schema.clubInvites.inviteeId });
      if (!invite) return false;

      await tx.insert(schema.clubMembers).values({ clubId, userId, role: "member" }).onConflictDoNothing();
      return true;
    });
  }

  public async declineInvite(clubId: string, userId: string) {
    await db
      .delete(schema.clubInvites)
      .where(and(eq(schema.clubInvites.clubId, clubId), eq(schema.clubInvites.inviteeId, userId)));
  }

  public isOwner(member: { role: string } | undefined) {
    return member?.role === "owner";
  }

  public isAdmin(member: { role: string } | undefined) {
    return member?.role === "admin";
  }

  public isOwnerOrAdmin(member: { role: string } | undefined) {
    return this.isOwner(member) || this.isAdmin(member);
  }
}

export const clubService = new ClubService();
