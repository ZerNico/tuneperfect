import { afterAll, beforeAll, describe, expect, it } from "bun:test";

import { SQL } from "bun";
import { drizzle } from "drizzle-orm/bun-sql";
import { migrate } from "drizzle-orm/bun-sql/migrator";

import { relations } from "../lib/db/relations";
import { clubMembers, clubs, lobbies, users } from "../lib/db/schema";
import { changeMembership } from "./membership";

// Never use the application's POSTGRES_URL. CI supplies a disposable Postgres service.
const url = process.env.TEST_POSTGRES_URL;

describe.skipIf(!url)("club membership in PostgreSQL", () => {
  if (!url) return;
  if (new URL(url).pathname !== "/tuneperfect_test") throw new Error("Expected a disposable tuneperfect_test database");
  const client = new SQL(url);
  const db = drizzle({ client, relations });
  beforeAll(async () => migrate(db, { migrationsFolder: "drizzle" }));
  afterAll(async () => client.close());

  async function setup() {
    const clubId = crypto.randomUUID();
    const owner = crypto.randomUUID();
    const first = crypto.randomUUID();
    const second = crypto.randomUUID();
    const lobbyId = crypto.randomUUID();
    await db.insert(clubs).values({ id: clubId, name: "Test" });
    await db.insert(lobbies).values({ id: lobbyId, clubId });
    await db.insert(users).values(
      [owner, first, second].map((id) => ({
        id,
        email: `${id}@example.invalid`,
        lobbyId: id !== owner ? lobbyId : null,
      })),
    );
    await db.insert(clubMembers).values([
      { clubId, userId: owner, role: "owner" },
      { clubId, userId: first },
      { clubId, userId: second },
    ]);
    const owners = async () =>
      (await db.query.clubMembers.findMany({ where: { clubId, role: "owner" } })).map((row) => row.userId);
    const selected = async () => (await db.query.lobbies.findFirst({ where: { id: lobbyId } }))?.clubId;
    return { clubId, owner, first, second, owners, selected };
  }

  it("only lets one of two concurrent transfers from the same owner succeed", async () => {
    const { clubId, owner, first, second, owners } = await setup();
    const results = await Promise.all(
      [first, second].map((userId) => changeMembership(db, clubId, owner, { type: "transfer", userId })),
    );
    expect(results.filter((failure) => failure?.code === "FORBIDDEN")).toHaveLength(1);
    expect(await owners()).toEqual([results[0] ? second : first]);
  });

  it("keeps exactly one owner when the recipient leaves during a transfer", async () => {
    const { clubId, owner, first, owners } = await setup();
    const [transfer, leave] = await Promise.all([
      changeMembership(db, clubId, owner, { type: "transfer", userId: first }),
      changeMembership(db, clubId, first, { type: "leave" }),
    ]);
    expect([transfer?.code, leave?.code]).toEqual(transfer ? ["NOT_FOUND", undefined] : [undefined, "FORBIDDEN"]);
    expect(await owners()).toEqual([transfer ? owner : first]);
  });

  it("clears the lobby selection only after the last member leaves or is removed", async () => {
    const { clubId, owner, first, second, selected } = await setup();
    await changeMembership(db, clubId, first, { type: "leave" });
    expect(await selected()).toBe(clubId);
    await changeMembership(db, clubId, owner, { type: "remove", userId: second });
    expect(await selected()).toBeNull();
  });
});
