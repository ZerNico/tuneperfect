import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";

import * as v from "valibot";

import { routes } from "../../scripts/contract";
import { gameContract } from "./game";

/**
 * Released games stay in use, while phones always load the newest app. So today's contract has to take every message a
 * released game sends (outputs), and what a phone with an older page still open sends to a newer game (inputs).
 *
 * If one of these fails, make the change optional or add a new route or variant. Never edit the recorded messages.
 */
const directory = path.resolve(import.meta.dir, "../../released");
const current = routes(gameContract);

for (const file of fs.readdirSync(directory)) {
  const released = JSON.parse(fs.readFileSync(path.join(directory, file), "utf8")) as Record<
    string,
    Partial<Record<"input" | "output", unknown[]>>
  >;

  describe(`messages of ${path.basename(file, ".json")}`, () => {
    for (const [route, recorded] of Object.entries(released)) {
      for (const direction of ["input", "output"] as const) {
        const messages = recorded[direction];
        if (!messages) continue;
        it(`${route} ${direction}`, () => {
          const schema = current.get(route)?.[direction] as v.GenericSchema | undefined;
          expect(schema, `${route} must keep its ${direction}`).toBeDefined();
          expect(messages.length).toBeGreaterThan(0);
          for (const message of messages) {
            const result = v.safeParse(schema!, message);
            const issues = result.issues?.map((issue) => `${v.getDotPath(issue) ?? "message"}: ${issue.message}`);
            expect(issues, JSON.stringify(message).slice(0, 300)).toBeUndefined();
          }
        });
      }
    }
  });
}
