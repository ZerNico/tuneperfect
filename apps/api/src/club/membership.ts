import { and, eq, notExists } from "drizzle-orm";

import type { DB } from "../lib/db";
import { clubMembers, clubs, lobbies, users } from "../lib/db/schema";

type MembershipChange =
  | { type: "leave" }
  | { type: "delete" }
  | { type: "remove"; userId: string }
  | { type: "transfer"; userId: string }
  | { type: "role"; userId: string; role: "member" | "admin" };

type Failure = { code: "NOT_FOUND" | "FORBIDDEN"; message: string };

/** A transfer, removal, role change or departure must see the owner left by the preceding change. */
export async function changeMembership(db: DB, clubId: string, actorId: string, change: MembershipChange) {
  return db.transaction(async (tx): Promise<Failure | undefined> => {
    // Lock the same row first for every change, then read the roles in a fresh statement.
    const [club] = await tx.select({ id: clubs.id }).from(clubs).where(eq(clubs.id, clubId)).for("update");
    if (!club) return { code: "NOT_FOUND", message: "Club not found" };

    const targetId = "userId" in change ? change.userId : actorId;
    const members = await tx.query.clubMembers.findMany({
      where: { clubId, userId: { in: [actorId, targetId] } },
      columns: { userId: true, role: true },
    });
    const actor = members.find((member) => member.userId === actorId);
    if (change.type !== "leave" && actor?.role !== "owner") {
      return { code: "FORBIDDEN", message: "Only the club owner can do this" };
    }
    if (change.type === "delete") {
      await tx.delete(clubs).where(eq(clubs.id, clubId));
      return;
    }

    const target = members.find((member) => member.userId === targetId);
    if (!target) return { code: "NOT_FOUND", message: "Member not found in this club" };
    if (target.role === "owner") {
      return { code: "FORBIDDEN", message: "You must transfer ownership before changing the owner's membership" };
    }

    const membership = (id: string) => and(eq(clubMembers.clubId, clubId), eq(clubMembers.userId, id));
    if (change.type === "transfer") {
      const [demoted] = await tx
        .update(clubMembers)
        .set({ role: "admin" })
        .where(membership(actorId))
        .returning({ id: clubMembers.userId });
      const [promoted] = await tx
        .update(clubMembers)
        .set({ role: "owner" })
        .where(membership(targetId))
        .returning({ id: clubMembers.userId });
      // Throw to roll back both updates if a membership disappeared outside this workflow.
      if (!demoted || !promoted) throw new Error("Could not transfer club ownership");
      return;
    }
    if (change.type === "role") {
      await tx.update(clubMembers).set({ role: change.role }).where(membership(targetId));
      return;
    }

    await tx.delete(clubMembers).where(membership(targetId));
    // Leaving the club (or being removed) doesn't leave the lobby. Stop showing the club's
    // scores there if this was its last member, without disturbing other lobbies using it.
    await tx
      .update(lobbies)
      .set({ clubId: null })
      .where(
        and(
          eq(lobbies.clubId, clubId),
          notExists(
            tx
              .select({ id: users.id })
              .from(users)
              .innerJoin(clubMembers, eq(clubMembers.userId, users.id))
              .where(and(eq(users.lobbyId, lobbies.id), eq(clubMembers.clubId, clubId))),
          ),
        ),
      );
  });
}
