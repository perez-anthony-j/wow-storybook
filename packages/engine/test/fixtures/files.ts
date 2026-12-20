import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import type { AddonFiles } from "@wow-storybook/contracts";

/** `AddonFiles` over a map from AddOns-relative path to file text. */
export function memoryFiles(files: Readonly<Record<string, string>>): AddonFiles {
  return {
    readText: async (path) => files[path] ?? null,
    list: async (prefix) => Object.keys(files).filter((path) => path.startsWith(prefix)),
  };
}

/** Every file of the fixture addon `addon` under this directory, keyed by AddOns-relative path. */
export async function fixtureAddon(addon: string): Promise<Record<string, string>> {
  const root = import.meta.dirname;
  const entries = await readdir(join(root, addon), { recursive: true, withFileTypes: true });
  const files: Record<string, string> = {};
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    files[relative(root, path).split("\\").join("/")] = await readFile(path, "utf8");
  }
  return files;
}
