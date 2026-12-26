import fs from "node:fs";
import path from "node:path";

/** An update replaces the game while it's closed, so only the next start knows whether it worked. */
export function createUpdateOutcome(dir: string) {
  const file = path.join(dir, "update-installing");
  const forget = () => fs.rmSync(file, { force: true });

  return {
    /** Right before the new version is installed. */
    expect(version: string) {
      try {
        fs.writeFileSync(file, version);
      } catch {
        // Then this one isn't counted.
      }
    },
    forget,
    /** What became of the last update, once. */
    take(currentVersion: string): "worked" | "failed" | undefined {
      try {
        const expected = fs.readFileSync(file, "utf8").replace(/^v/, "");
        forget();
        return expected === currentVersion ? "worked" : "failed";
      } catch {
        return undefined;
      }
    },
  };
}
