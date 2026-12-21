import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * The directory of the highest build that `extract` wrote under `root`, or
 * null when `root` holds no extracted build.
 */
export async function newestClientData(root: string): Promise<string | null> {
  const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
  const builds = await Promise.all(
    entries
      .filter((entry) => entry.isDirectory())
      .map(async (entry) => {
        const directory = join(root, entry.name);
        const manifest = await readFile(join(directory, "manifest.json"), "utf8").catch(() => null);
        return manifest === null ? null : { directory, buildNumber: Number((JSON.parse(manifest) as { buildNumber: number }).buildNumber) };
      }),
  );
  return builds.filter((build) => build !== null).sort((left, right) => right.buildNumber - left.buildNumber)[0]?.directory ?? null;
}
