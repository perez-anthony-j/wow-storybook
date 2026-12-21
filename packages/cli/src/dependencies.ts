import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { join } from "node:path";
import { TOC_SUFFIXES, tocDependencyKind, tocDirective, tocNames } from "@wow-storybook/contracts";
import { isWithin } from "./containment.ts";

const LOAD_CONDITION = /\[[^\]]*\]/g;

async function dependencyNames(folder: string): Promise<string[]> {
  const tocs = (await readdir(folder, { withFileTypes: true })).filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".toc"));
  const texts = await Promise.all(tocs.map((entry) => readFile(join(folder, entry.name), "utf8")));
  return texts.flatMap((text) =>
    text.split(/\r?\n/).flatMap((line) => {
      const directive = tocDirective(line.trim());
      return directive === null || tocDependencyKind(directive.key) === null ? [] : tocNames(directive.value.replace(LOAD_CONDITION, ""));
    }),
  );
}

/**
 * The real names of the addon folders beside `scope` under `root` that the
 * TOCs of `scope` name in a `Dep…`, `RequiredDep…` or `OptionalDep…` field,
 * directly or through the TOCs of other such folders, matched without
 * regard to case. Every TOC in a folder and every such field counts,
 * whatever its load conditions, so the result holds at least the folders
 * the engine loads. A folder whose real path is not inside `root`, or that
 * directly holds no TOC file named after it with one of the
 * {@link TOC_SUFFIXES}, is left out.
 */
export async function dependencyFolders(root: string, scope: string): Promise<string[]> {
  const realRoot = await realpath(root);
  const siblings = new Map(
    (await readdir(root, { withFileTypes: true })).filter((entry) => entry.isDirectory() || entry.isSymbolicLink()).map((entry) => [entry.name.toLowerCase(), entry.name]),
  );
  const seen = new Set([scope.toLowerCase()]);
  const found: string[] = [];
  const pending = [scope];
  for (let folder = pending.pop(); folder !== undefined; folder = pending.pop()) {
    for (const name of await dependencyNames(join(root, folder))) {
      const sibling = siblings.get(name.toLowerCase());
      if (sibling === undefined || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      const real = await realpath(join(root, sibling)).catch(() => null);
      if (real === null || real === realRoot || !isWithin(realRoot, real) || !(await stat(real)).isDirectory()) continue;
      const tocs = new Set(TOC_SUFFIXES.map((suffix) => `${sibling}${suffix}.toc`.toLowerCase()));
      if (!(await readdir(real, { withFileTypes: true })).some((entry) => entry.isFile() && tocs.has(entry.name.toLowerCase()))) continue;
      found.push(sibling);
      pending.push(sibling);
    }
  }
  return found;
}
