import { and, desc, eq, getTableColumns, inArray, or, sql } from "drizzle-orm";

import { db as database, type DB } from "../lib/db";
import { clubMembers, highscores, lobbies, users } from "../lib/db/schema";

export class HighscoreService {
  constructor(private readonly db: DB = database) {}

  async setHighscore(hash: string, userId: string, score: number, difficulty: "easy" | "medium" | "hard" = "easy") {
    const [highscore] = await this.db
      .insert(highscores)
      .values({ hash, userId, score, difficulty })
      .onConflictDoUpdate({
        target: [highscores.hash, highscores.userId, highscores.difficulty],
        set: { score },
        setWhere: sql`${score} > ${highscores.score}`,
      })
      .returning();

    return highscore;
  }

  async getHighscoresForLobby(lobbyId: string, hash: string, difficulty?: "easy" | "medium" | "hard") {
    // A user can be both present and in the selected club. A semi-join keeps each score once.
    const clubUsers = this.db
      .select({ id: clubMembers.userId })
      .from(lobbies)
      .innerJoin(clubMembers, eq(clubMembers.clubId, lobbies.clubId))
      .where(eq(lobbies.id, lobbyId));

    return this.db
      .select({
        ...getTableColumns(highscores),
        user: {
          id: users.id,
          username: users.username,
          image: users.image,
        },
      })
      .from(highscores)
      .innerJoin(users, eq(highscores.userId, users.id))
      .where(
        and(
          eq(highscores.hash, hash),
          difficulty ? eq(highscores.difficulty, difficulty) : undefined,
          or(eq(users.lobbyId, lobbyId), inArray(highscores.userId, clubUsers)),
        ),
      )
      .orderBy(desc(highscores.score));
  }
}

export const highscoreService = new HighscoreService();
