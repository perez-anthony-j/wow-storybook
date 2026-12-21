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
 * up without regard to case; when a key repeats, the last line whose load
 * conditions hold wins. `files` are the file lines in order whose load
 * conditions hold, with backslashes turned into slashes and the `[Family]`
 * and `[Game]` path tokens replaced, relative to the addon folder.
 * `dependencies` collects every `Dep…` and `RequiredDep…` line and
 * `optionalDependencies` every `OptionalDep…` line, in order.
 */
export interface Toc {
  readonly path: string;
  readonly metadata: ReadonlyMap<string, string>;
  readonly files: readonly string[];
  readonly dependencies: readonly string[];
  readonly optionalDependencies: readonly string[];
  readonly problems: readonly TocProblem[];
}

const DIRECTIVE = /^##\s*([^:]+?)\s*:\s*(.*?)\s*$/;
const TRAILING_CONDITIONS = /(?:\s*\[[^\]]*\])+\s*$/;
const CONDITION = /\[\s*([^\s\]]+)\s*([^\]]*)\]/g;
const PATH_TOKEN = /\[(family|game)\]/gi;
const PATH_TOKENS: Readonly<Record<string, string>> = { family: "Mainline", game: "Camelot" };

type Condition = (values: readonly string[]) => boolean;

const allowLoad: Condition = (values) => values.includes("game") || values.includes("both");
const allowLoadGameType: Condition = (values) => values.some((value) => GAME_TYPES.has(value));
const excludeLoadGameType: Condition = (values) => !values.some((value) => GAME_TYPES.has(value));

const CONDITIONS: ReadonlyMap<string, Condition> = new Map([
  ["allowloadgametype", allowLoadGameType],
  ["excludeloadgametype", excludeLoadGameType],
  ["allowloadtextlocale", (values) => values.includes(TEXT_LOCALE.toLowerCase())],
  ["excludeloadtextlocale", (values) => !values.includes(TEXT_LOCALE.toLowerCase())],
  ["allowload", allowLoad],
  ["allowloadenvironment", (values) => values.includes("global")],
  ["loadintoenvironment", () => true],
  ["bootstrap", () => false],
]);

const ADDON_CONDITIONS: readonly (readonly [key: string, condition: Condition])[] = [
  ["allowload", allowLoad],
  ["allowloadgametype", allowLoadGameType],
  ["excludeloadgametype", excludeLoadGameType],
];

function conditionValues(rest: string): string[] {
  return rest.toLowerCase().split(/[\s,]+/).filter((value) => value !== "");
}

function trailingConditions(line: string): [name: string, rest: string][] {
  return [...(TRAILING_CONDITIONS.exec(line)?.[0] ?? "").matchAll(CONDITION)].map(([, name = "", rest = ""]) => [name, rest]);
}

/**
 * Whether every `[Condition value, value]` group at the end of the file line
 * holds: an `Allow` group when one of its values matches this client, an
 * `Exclude` group when none does. An unknown condition does not hold and is
 * added to `problems`.
 */
function conditionsHold(line: string, number: number, problems: TocProblem[]): boolean {
  let holds = true;
  for (const [name, rest] of trailingConditions(line)) {
    const condition = CONDITIONS.get(name.toLowerCase());
    if (condition === undefined) {
      problems.push({ line: number, message: `Unknown TOC load condition [${name}] on ${line.replace(TRAILING_CONDITIONS, "")}` });
      holds = false;
    } else if (!condition(conditionValues(rest))) {
      holds = false;
    }
  }
  return holds;
}

/**
 * A directive value without its trailing load conditions, or null when they
 * do not hold. Trailing brackets that are not all known conditions are part
 * of the value.
 */
function directiveValue(value: string): string | null {
  const groups = trailingConditions(value);
  const outcomes = groups.flatMap(([name, rest]) => {
    const condition = CONDITIONS.get(name.toLowerCase());
    return condition === undefined ? [] : [condition(conditionValues(rest))];
  });
  if (groups.length === 0 || outcomes.length < groups.length) return value;
  return outcomes.every((holds) => holds) ? value.replace(TRAILING_CONDITIONS, "") : null;
}

function names(value: string): string[] {
  return value
    .split(",")
    .map((name) => name.trim())
    .filter((name) => name !== "");
}

export function parseToc(path: string, text: string): Toc {
  const metadata = new Map<string, string>();
  const files: string[] = [];
  const dependencies: string[] = [];
  const optionalDependencies: string[] = [];
  const problems: TocProblem[] = [];
  for (const [index, raw] of text.split(/\r?\n/).entries()) {
    const line = raw.trim();
    const directive = DIRECTIVE.exec(line);
    if (directive !== null) {
      const [, rawKey = "", rawValue = ""] = directive;
      const key = rawKey.toLowerCase();
      const value = directiveValue(rawValue);
      if (value === null) continue;
      metadata.set(key, value);
      if (key.startsWith("dep") || key.startsWith("requireddep")) dependencies.push(...names(value));
      else if (key.startsWith("optionaldep")) optionalDependencies.push(...names(value));
    } else if (line !== "" && !line.startsWith("#") && conditionsHold(line, index + 1, problems)) {
      files.push(
        line
          .replace(TRAILING_CONDITIONS, "")
          .replace(PATH_TOKEN, (_token, name: string) => PATH_TOKENS[name.toLowerCase()] ?? name)
          .replaceAll("\\", "/"),
      );
    }
  }
  return { path, metadata, files, dependencies, optionalDependencies, problems };
}

/**
 * Whether the client loads the addon at all: its `AllowLoad`,
 * `AllowLoadGameType` and `ExcludeLoadGameType` fields, each absent or
 * holding for this client.
 */
export function loadsInThisClient(toc: Toc): boolean {
  return ADDON_CONDITIONS.every(([key, condition]) => {
    const value = toc.metadata.get(key);
    return value === undefined || condition(conditionValues(value));
  });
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

  /** The most specific TOC named after the addon's folder, or null when it has none. */
  tocPath(): string | null {
    const folder = this.addon.slice(this.addon.lastIndexOf("/") + 1);
    for (const suffix of TOC_SUFFIXES) {
      const path = this.resolve(`${folder}${suffix}.toc`);
      if (path !== null) return path;
    }
    return null;
  }
}
