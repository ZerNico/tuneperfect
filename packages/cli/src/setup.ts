import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

export function setup() {
  const examples = [...new Bun.Glob("apps/*/.env.example").scanSync()].toSorted();
  if (!examples.length) throw new Error("No app templates found. Run setup from the repository root.");

  for (const example of examples) {
    const dir = dirname(example);
    const target = join(dir, ".env");
    if (existsSync(target)) {
      console.log(`Kept ${target}`);
      continue;
    }

    let contents = readFileSync(example, "utf8");
    if (basename(dir) === "api") {
      const key = /^JWT_SECRET=.*$/m;
      if (!key.test(contents)) throw new Error(`Missing JWT_SECRET in ${example}`);
      contents = contents.replace(key, `JWT_SECRET=${randomBytes(32).toString("hex")}`);
    }

    writeFileSync(target, contents, { flag: "wx", mode: 0o600 });
    console.log(`Created ${target}`);
  }
}
