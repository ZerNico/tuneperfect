import semver from "semver";
import * as v from "valibot";

export interface DownloadTotal {
  version: string;
  system: "windows" | "macos" | "linux";
  total: number;
}

const ReleasesSchema = v.array(
  v.object({
    tag_name: v.string(),
    draft: v.boolean(),
    assets: v.array(v.object({ name: v.string(), download_count: v.number() })),
  }),
);

/** By installer. macOS updates use an archive of their own, on Windows and Linux they download the same file. */
const SYSTEM_OF: [RegExp, DownloadTotal["system"]][] = [
  [/\.exe$/, "windows"],
  [/\.dmg$/, "macos"],
  [/\.(AppImage|deb|rpm)$/, "linux"],
];

/** How often each release was downloaded so far, for the newest releases. */
export function parseDownloads(response: unknown): DownloadTotal[] {
  const totals = new Map<string, DownloadTotal>();
  for (const release of v.parse(ReleasesSchema, response)) {
    const version = semver.clean(release.tag_name);
    if (!version || release.draft) continue;
    for (const asset of release.assets) {
      const system = SYSTEM_OF.find(([pattern]) => pattern.test(asset.name))?.[1];
      if (!system) continue;
      const key = `${version} ${system}`;
      totals.set(key, { version, system, total: asset.download_count + (totals.get(key)?.total ?? 0) });
    }
  }
  return [...totals.values()];
}

export async function fetchDownloads(githubRepo: string) {
  const response = await fetch(`https://api.github.com/repos/${githubRepo}/releases?per_page=30`, {
    headers: { accept: "application/vnd.github+json" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  return parseDownloads(await response.json());
}
