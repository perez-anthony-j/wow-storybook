import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";

const DEPENDENCY_FIELD = /^##\s*(?:dep|requireddep|optionaldep)[^:]*:(.*)$/i;
const LOAD_CONDITION = /\[[^\]]*\]/g;

function insideRoot(realRoot: string, real: string): boolean {
  const offset = relative(realRoot, real);
  return offset !== "" && offset !== ".." && !offset.startsWith(`..${sep}`) && !isAbsolute(offset);
}

async function dependencyNames(folder: string): Promise<string[]> {
  const tocs = (await readdir(folder, { withFileTypes: true })).filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".toc"));
  const texts = await Promise.all(tocs.map((entry) => readFile(join(folder, entry.name), "utf8")));
  return texts.flatMap((text) =>
    text.split(/\r?\n/).flatMap((line) => {
      const value = DEPENDENCY_FIELD.exec(line.trim())?.[1];
      return value === undefined ? [] : value.replace(LOAD_CONDITION, "").split(",").map((name) => name.trim()).filter((name) => name !== "");
    }),
  );
}

/**
 * The real names of the folders beside `scope` under `root` that the TOCs of
 * `scope` name in a `Dep…`, `RequiredDep…` or `OptionalDep…` field,
 * directly or through the TOCs of other such folders, matched without
 * regard to case. Every TOC in a folder and every such field counts,
 * whatever its load conditions, so the result holds at least the folders
 * the engine loads. A folder whose real path is not inside `root` is left
 * out.
 */
export async function dependencyFolders(root: string, scope: string): Promise<string[]> {
  const realRoot = await realpath(root);
  const siblings = new Map<string, string>();
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
    const real = await realpath(join(root, entry.name)).catch(() => null);
    if (real !== null && insideRoot(realRoot, real) && (await stat(real)).isDirectory()) siblings.set(entry.name.toLowerCase(), entry.name);
  }
  const seen = new Set([scope.toLowerCase()]);
  const found: string[] = [];
  const pending = [scope];
  for (let folder = pending.pop(); folder !== undefined; folder = pending.pop()) {
    for (const name of await dependencyNames(join(root, folder))) {
      const sibling = siblings.get(name.toLowerCase());
      if (sibling === undefined || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      found.push(sibling);
      pending.push(sibling);
    }
  }
  return found;
}
