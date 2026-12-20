import crypto from "node:crypto";

import { addDays, differenceInSeconds } from "date-fns";
import { and, eq, exists, inArray, isNotNull, isNull, notInArray } from "drizzle-orm";
import jwt from "jsonwebtoken";
import * as v from "valibot";

import { env } from "../config/env";
import { db as database, type DB } from "../lib/db";
import * as schema from "../lib/db/schema";
import { publicUserColumns } from "../user/models";
import { tryCatch } from "../utils/try-catch";
import { LobbyTokenSchema } from "./models";

const userIdSchema = v.pipe(v.string(), v.uuid());

export class LobbyService {
  constructor(private readonly db: DB = database) {}

  async exists(id: string) {
    return !!(await this.db.query.lobbies.findFirst({ where: { id }, columns: { id: true } }));
  }

  async hasMembers(lobbyId: string) {
    return !!(await this.db.query.users.findFirst({ where: { lobbyId }, columns: { id: true } }));
  }

  /** Signals and score submissions accept arbitrary IDs. A malformed ID is not a member, not a Postgres cast error. */
  async getUserLobbyId(id: string) {
    if (!v.is(userIdSchema, id)) return null;
    const user = await this.db.query.users.findFirst({ where: { id }, columns: { lobbyId: true } });
    return user?.lobbyId ?? null;
  }

  async getLobbyById(id: string) {
    const lobby = await this.db.query.lobbies.findFirst({
      where: {
        id,
      },
      with: {
        users: {
          columns: publicUserColumns,
        },
        selectedClub: {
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

    return lobby;
  }

  async createLobby() {
    const [lobby] = await this.db
      .insert(schema.lobbies)
      .values({
        id: this.generateLobbyCode(),
      })
      .returning();

    return lobby;
  }

  private generateLobbyCode(length = 8) {
    const characters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

    return Array.from({ length }, () => characters[crypto.randomInt(characters.length)]).join("");
  }

  public async generateLobbyToken(lobbyId: string) {
    const expires = addDays(new Date(), 7);

    const token = jwt.sign(
      {
        type: "lobby",
      },
      env.JWT_SECRET,
      {
        expiresIn: differenceInSeconds(expires, new Date()),
        subject: lobbyId,
        issuer: env.API_URL,
        audience: env.API_URL,
      },
    );

    return token;
  }

  async verifyLobbyToken(accessToken: string) {
    const [error, decoded] = await tryCatch(() =>
      jwt.verify(accessToken, env.JWT_SECRET, { issuer: env.API_URL, audience: env.API_URL, algorithms: ["HS256"] }),
    );

    if (error) {
      return null;
    }

    const result = v.safeParse(LobbyTokenSchema, decoded);

    if (!result.success) {
      return null;
    }

    return result.output;
  }

  async joinLobby(lobbyId: string, userId: string) {
    const previousLobbyId = await this.getUserLobbyId(userId);

    await this.db
      .update(schema.users)
      .set({
        lobbyId,
      })
      .where(eq(schema.users.id, userId));

    // If no club has been selected for the lobby yet, auto-select one of the
    // joining user's clubs so additional scores are shown without manual selection.
    await this.autoSelectClubForLobby(lobbyId, userId);

    if (previousLobbyId && previousLobbyId !== lobbyId) {
      await this.releaseUnusedClub(previousLobbyId);
    }
  }

  private async autoSelectClubForLobby(lobbyId: string, userId: string) {
    // Pick any of the joining player's clubs, but never overwrite an existing choice.
    await this.db
      .update(schema.lobbies)
      .set({ clubId: schema.clubMembers.clubId })
      .from(schema.clubMembers)
      .innerJoin(schema.users, eq(schema.users.id, schema.clubMembers.userId))
      .where(
        and(
          eq(schema.lobbies.id, lobbyId),
          isNull(schema.lobbies.clubId),
          eq(schema.users.id, userId),
          eq(schema.users.lobbyId, lobbyId),
        ),
      );
  }

  async leaveLobby(userId: string) {
    const previousLobbyId = await this.getUserLobbyId(userId);

    await this.db.update(schema.users).set({ lobbyId: null }).where(eq(schema.users.id, userId));

    if (previousLobbyId) {
      await this.releaseUnusedClub(previousLobbyId);
    }
  }

  async kickUser(lobbyId: string, userId: string) {
    await this.db
      .update(schema.users)
      .set({ lobbyId: null })
      .where(and(eq(schema.users.lobbyId, lobbyId), eq(schema.users.id, userId)));

    await this.releaseUnusedClub(lobbyId);
  }

  /** A subquery, not an array of every user and club brought into the API process. */
  private clubIdsForLobby(lobbyId: string, clubId?: string) {
    return this.db
      .select({ id: schema.clubMembers.clubId })
      .from(schema.users)
      .innerJoin(schema.clubMembers, eq(schema.clubMembers.userId, schema.users.id))
      .where(and(eq(schema.users.lobbyId, lobbyId), clubId ? eq(schema.clubMembers.clubId, clubId) : undefined));
  }

  private async releaseUnusedClub(lobbyId: string) {
    await this.db
      .update(schema.lobbies)
      .set({ clubId: null })
      .where(
        and(
          eq(schema.lobbies.id, lobbyId),
          isNotNull(schema.lobbies.clubId),
          notInArray(schema.lobbies.clubId, this.clubIdsForLobby(lobbyId)),
        ),
      );
  }

  async deleteLobby(lobbyId: string) {
    await this.db.delete(schema.lobbies).where(eq(schema.lobbies.id, lobbyId));
  }

  async updateLobbySelectedClub(lobbyId: string, clubId: string | null) {
    const [updatedLobby] = await this.db
      .update(schema.lobbies)
      .set({ clubId })
      .where(
        and(
          eq(schema.lobbies.id, lobbyId),
          clubId === null ? undefined : exists(this.clubIdsForLobby(lobbyId, clubId)),
        ),
      )
      .returning();
    return updatedLobby;
  }

  async getAvailableClubsForLobby(lobbyId: string) {
    return this.db
      .select()
      .from(schema.clubs)
      .where(inArray(schema.clubs.id, this.clubIdsForLobby(lobbyId)));
  }
}

export const lobbyService = new LobbyService();
