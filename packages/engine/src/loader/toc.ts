import type { AddonFiles } from "@wow-storybook/contracts";

/**
 * TOC file names the loader accepts, most specific first. The client picks a
 * flavor-suffixed TOC over the plain one; which suffixes this client honours
 * is unverified.
 */
export const TOC_SUFFIXES = ["_Forever", "-Forever", "_Camelot", "_Mainline", "-Mainline", ""] as const;

/** The text locale of the client the preview stands in for. */
export const TEXT_LOCALE = "enUS";

/**
 * The game types the client matches, lower-cased. The client's own TOCs pair
 * `camelot` with `standard` and `classic` as alternatives, and carve `camelot`
 * out of `mainline` files with `[ExcludeLoadGameType camelot]`, so this client
 * is taken to match `camelot` and `mainline` and none of the others.
 */
export const GAME_TYPES: ReadonlySet<string> = new Set(["camelot", "mainline"]);

/** A problem reading one TOC line, at `line` (1-based). */
export interface TocProblem {
  readonly line: number;
  readonly message: string;
}

/**
 * A parsed TOC. `metadata` keys are lower-cased, since the client looks them
 * up without regard to case. `files` are the file lines in order whose load
 * conditions hold, with backslashes turned into slashes, relative to the
 * addon folder.
 */
export interface Toc {
  readonly path: string;
  readonly metadata: ReadonlyMap<string, string>;
  readonly files: readonly string[];
  readonly problems: readonly TocProblem[];
}

const DIRECTIVE = /^##\s*([^:]+?)\s*:\s*(.*?)\s*$/;
const TRAILING_CONDITIONS = /(?:\s*\[[^\]]*\])+\s*$/;
const CONDITION = /\[\s*([^\s\]]+)\s*([^\]]*)\]/g;

type Condition = (values: readonly string[]) => boolean;

const CONDITIONS: ReadonlyMap<string, Condition> = new Map([
  ["allowloadgametype", (values) => values.some((value) => GAME_TYPES.has(value))],
  ["excludeloadgametype", (values) => !values.some((value) => GAME_TYPES.has(value))],
  ["allowloadtextlocale", (values) => values.includes(TEXT_LOCALE.toLowerCase())],
  ["excludeloadtextlocale", (values) => !values.includes(TEXT_LOCALE.toLowerCase())],
]);

/**
 * Whether every `[Condition value, value]` group at the end of the file line
 * holds: an `Allow` group when one of its values matches this client, an
 * `Exclude` group when none does. An unknown condition does not hold and is
 * added to `problems`.
 */
function conditionsHold(line: string, number: number, problems: TocProblem[]): boolean {
  let holds = true;
  for (const [, name = "", rest = ""] of (TRAILING_CONDITIONS.exec(line)?.[0] ?? "").matchAll(CONDITION)) {
    const condition = CONDITIONS.get(name.toLowerCase());
    if (condition === undefined) {
      problems.push({ line: number, message: `Unknown TOC load condition [${name}] on ${line.replace(TRAILING_CONDITIONS, "")}` });
      holds = false;
    } else if (!condition(rest.toLowerCase().split(/[\s,]+/).filter((value) => value !== ""))) {
      holds = false;
    }
  }
  return holds;
}

export function parseToc(path: string, text: string): Toc {
  const metadata = new Map<string, string>();
  const files: string[] = [];
  const problems: TocProblem[] = [];
  for (const [index, raw] of text.split(/\r?\n/).entries()) {
    const line = raw.trim();
    const directive = DIRECTIVE.exec(line);
    if (directive !== null) {
      const [, key = "", value = ""] = directive;
      metadata.set(key.toLowerCase(), value);
    } else if (line !== "" && !line.startsWith("#") && conditionsHold(line, index + 1, problems)) {
      files.push(line.replace(TRAILING_CONDITIONS, "").replaceAll("\\", "/"));
    }
  }
  return { path, metadata, files, problems };
}

/** The comma-separated names of a list field such as `SavedVariables`. */
export function tocList(toc: Toc, key: string): string[] {
  const value = toc.metadata.get(key.toLowerCase());
  if (value === undefined) return [];
  return value
    .split(",")
    .map((name) => name.trim())
    .filter((name) => name !== "");
}

/**
 * Every file under `<addon>/`, looked up by path without regard to case, as
 * the client does on Windows.
 */
export class AddonDirectory {
  readonly addon: string;
  private readonly byLowerPath: ReadonlyMap<string, string>;

  private constructor(addon: string, paths: readonly string[]) {
    this.addon = addon;
    this.byLowerPath = new Map(paths.map((path) => [path.toLowerCase(), path]));
  }

  static async open(files: AddonFiles, addon: string): Promise<AddonDirectory> {
    return new AddonDirectory(addon, await files.list(`${addon}/`));
  }

  /** The stored path for `relative` (relative to the addon folder), or null when there is no such file. */
  resolve(relative: string): string | null {
    return this.byLowerPath.get(`${this.addon}/${relative}`.toLowerCase()) ?? null;
  }

  /** Every path under `<addon>/<relativeDirectory>/` ending in `.lua`, in name order. */
  luaFilesUnder(relativeDirectory: string): string[] {
    const prefix = `${this.addon}/${relativeDirectory}/`.toLowerCase();
    return [...this.byLowerPath]
      .filter(([lower]) => lower.startsWith(prefix) && lower.endsWith(".lua"))
      .map(([, path]) => path)
      .sort();
  }

  /** The most specific TOC for the addon, or null when it has none. */
  tocPath(): string | null {
    for (const suffix of TOC_SUFFIXES) {
      const path = this.resolve(`${this.addon}${suffix}.toc`);
      if (path !== null) return path;
    }
    return null;
  }
}
