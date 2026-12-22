import { isAbsolute, relative, sep } from "node:path";

/** Whether `target` is `directory` itself or a path inside it. */
export function isWithin(directory: string, target: string): boolean {
  const offset = relative(directory, target);
  return offset === "" || !(offset === ".." || offset.startsWith(`..${sep}`) || isAbsolute(offset));
}
