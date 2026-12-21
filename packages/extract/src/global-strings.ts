import { readDb2 } from "./db2.ts";

export const GLOBAL_STRINGS_FILE_ID = 1394440;

export function parseGlobalStrings(data: Buffer): Record<string, string> {
  const strings: Record<string, string> = {};
  for (const { values } of readDb2(data, [0, 1])) {
    strings[String(values[0])] = String(values[1]);
  }
  return strings;
}
