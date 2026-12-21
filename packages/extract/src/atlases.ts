import type { Atlas } from "@wow-storybook/contracts";
import { readDb2 } from "./db2.ts";

export const UI_TEXTURE_ATLAS_FILE_ID = 897470;
export const UI_TEXTURE_ATLAS_MEMBER_FILE_ID = 897532;

const TILES_VERTICALLY = 0x2;
const TILES_HORIZONTALLY = 0x4;

export function parseAtlases(atlasData: Buffer, memberData: Buffer): Record<string, Atlas> {
  const sheets = new Map(readDb2(atlasData, []).map(({ id, values }) => [id, values.map(Number)]));
  const atlases: Record<string, Atlas> = {};
  const chosen = new Map<string, number>();
  for (const { id, values } of readDb2(memberData, [0])) {
    const [, , sheetId = 0, width = 0, height = 0, left = 0, right = 0, top = 0, bottom = 0, , overrideWidth = 0, overrideHeight = 0, flags = 0] =
      values.map(Number);
    const sheet = sheets.get(sheetId);
    const name = String(values[0]).toLowerCase();
    if (sheet === undefined || (chosen.get(name) ?? -1) > id) {
      continue;
    }
    chosen.set(name, id);
    const [, file = 0, , sheetWidth = 0, sheetHeight = 0] = sheet;
    atlases[name] = {
      file,
      sheetWidth,
      sheetHeight,
      left,
      right,
      top,
      bottom,
      width: overrideWidth || width,
      height: overrideHeight || height,
      rawWidth: width,
      rawHeight: height,
      tilesHorizontally: (flags & TILES_HORIZONTALLY) !== 0,
      tilesVertically: (flags & TILES_VERTICALLY) !== 0,
    };
  }
  return atlases;
}
