import type { AddonFiles } from "@wow-storybook/contracts";

/**
 * TOC file names the loader accepts, most specific first. The client picks a
 * flavor-suffixed TOC over the plain one; which suffixes this client honours
 * is unverified.
 */
export const TOC_SUFFIXES = ["_Forever", "-Forever", "_Mainline", "-Mainline", ""] as const;

/**
 * A parsed TOC. `metadata` keys are lower-cased, since the client looks them
 * up without regard to case. `files` are the file lines in order, with
 * backslashes turned into slashes, relative to the addon folder.
 */
export interface Toc {
  readonly path: string;
  readonly metadata: ReadonlyMap<string, string>;
  readonly files: readonly string[];
}

const DIRECTIVE = /^##\s*([^:]+?)\s*:\s*(.*?)\s*$/;

export function parseToc(path: string, text: string): Toc {
  const metadata = new Map<string, string>();
  const files: string[] = [];
  for (const raw of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const line = raw.trim();
    const directive = DIRECTIVE.exec(line);
    if (directive !== null) {
      const [, key = "", value = ""] = directive;
      metadata.set(key.toLowerCase(), value);
    } else if (line !== "" && !line.startsWith("#")) {
      files.push(line.replaceAll("\\", "/"));
    }
  }
  return { path, metadata, files };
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
