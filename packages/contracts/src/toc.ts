/**
 * TOC file names the loader accepts for an addon folder, as the text between
 * the folder name and `.toc`, most specific first. The client picks a
 * flavor-suffixed TOC over the plain one; which suffixes this client honours
 * is unverified.
 */
export const TOC_SUFFIXES = ["_Forever", "-Forever", "_Camelot", "_Mainline", "-Mainline", ""] as const;

const DIRECTIVE = /^##\s*([^:]+?)\s*:\s*(.*?)\s*$/;

/** A trimmed `## Key: value` TOC line as its lower-cased key and its value, or null for any other line. */
export function tocDirective(line: string): { key: string; value: string } | null {
  const directive = DIRECTIVE.exec(line);
  if (directive === null) return null;
  const [, key = "", value = ""] = directive;
  return { key: key.toLowerCase(), value };
}

/**
 * The dependency list a TOC field adds its names to, given its lower-cased
 * key: `required` for `Dep…` and `RequiredDep…`, `optional` for
 * `OptionalDep…`, null for every other field.
 */
export function tocDependencyKind(key: string): "required" | "optional" | null {
  if (key.startsWith("dep") || key.startsWith("requireddep")) return "required";
  return key.startsWith("optionaldep") ? "optional" : null;
}

/** The comma-separated names of a TOC list value. */
export function tocNames(value: string): string[] {
  return value
    .split(",")
    .map((name) => name.trim())
    .filter((name) => name !== "");
}
