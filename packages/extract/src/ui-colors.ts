import { readDb2 } from "./db2.ts";

export const GLOBAL_COLOR_FILE_ID = 4328468;

export interface UiColor {
  baseTag: string;
  color: { r: number; g: number; b: number; a: number };
}

export function parseUiColors(data: Buffer): UiColor[] {
  const seen = new Set<string>();
  const colors: UiColor[] = [];
  for (const { values } of readDb2(data, [0])) {
    const baseTag = String(values[0]);
    if (seen.has(baseTag)) {
      continue;
    }
    seen.add(baseTag);
    const argb = Number(values[1]) >>> 0;
    colors.push({
      baseTag,
      color: { r: ((argb >>> 16) & 0xff) / 255, g: ((argb >>> 8) & 0xff) / 255, b: (argb & 0xff) / 255, a: (argb >>> 24) / 255 },
    });
  }
  return colors;
}
