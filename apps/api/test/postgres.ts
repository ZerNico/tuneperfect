import { afterAll, beforeAll, describe } from "bun:test";

import { SQL } from "bun";
import { drizzle } from "drizzle-orm/bun-sql";
import { migrate } from "drizzle-orm/bun-sql/migrator";

import type { DB } from "../src/lib/db";
import { relations } from "../src/lib/db/relations";

/** Opt in with a disposable Postgres service, never the application's POSTGRES_URL. */
export function describePostgres(name: string, suite: (db: DB, queries: string[]) => void) {
  const url = process.env.TEST_POSTGRES_URL;
  describe.skipIf(!url)(name, () => {
    if (!url) return;
    if (new URL(url).pathname !== "/tuneperfect_test")
      throw new Error("Expected a disposable tuneperfect_test database");
    const client = new SQL(url);
    const queries: string[] = [];
    const db = drizzle({ client, relations, logger: { logQuery: (query) => queries.push(query) } });
    beforeAll(async () => migrate(db, { migrationsFolder: "drizzle" }));
    afterAll(async () => client.close());
    suite(db, queries);
  });
}
