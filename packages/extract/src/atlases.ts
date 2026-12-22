import type { Atlas } from "@wow-storybook/contracts";
import { readDb2 } from "./db2.ts";

export const UI_TEXTURE_ATLAS_FILE_ID = 897470;
export const UI_TEXTURE_ATLAS_MEMBER_FILE_ID = 897532;

const TILES_VERTICALLY = 0x2;
const TILES_HORIZONTALLY = 0x4;
const SHEET_FILE = 1;
const SHEET_WIDTH = 3;
const SHEET_HEIGHT = 4;
const MEMBER_NAME = 0;
const MEMBER_SHEET = 2;
const MEMBER_WIDTH = 3;
const MEMBER_HEIGHT = 4;
const MEMBER_LEFT = 5;
const MEMBER_RIGHT = 6;
const MEMBER_TOP = 7;
const MEMBER_BOTTOM = 8;
const MEMBER_OVERRIDE_WIDTH = 10;
const MEMBER_OVERRIDE_HEIGHT = 11;
const MEMBER_FLAGS = 12;

export function parseAtlases(atlasData: Buffer, memberData: Buffer): Record<string, Atlas> {
  const sheets = new Map(readDb2(atlasData, []).map(({ id, values }) => [id, values.map(Number)]));
  const atlases: Record<string, Atlas> = {};
  const chosen = new Map<string, number>();
  for (const { id, values } of readDb2(memberData, [MEMBER_NAME])) {
    const field = (column: number): number => Number(values[column] ?? 0);
    const sheet = sheets.get(field(MEMBER_SHEET));
    const name = String(values[MEMBER_NAME]).toLowerCase();
    if (sheet === undefined || (chosen.get(name) ?? -1) > id) {
      continue;
    }
    chosen.set(name, id);
    const width = field(MEMBER_WIDTH);
    const height = field(MEMBER_HEIGHT);
    const flags = field(MEMBER_FLAGS);
    atlases[name] = {
      file: sheet[SHEET_FILE] ?? 0,
      sheetWidth: sheet[SHEET_WIDTH] ?? 0,
      sheetHeight: sheet[SHEET_HEIGHT] ?? 0,
      left: field(MEMBER_LEFT),
      right: field(MEMBER_RIGHT),
      top: field(MEMBER_TOP),
      bottom: field(MEMBER_BOTTOM),
      width: field(MEMBER_OVERRIDE_WIDTH) || width,
      height: field(MEMBER_OVERRIDE_HEIGHT) || height,
      rawWidth: width,
      rawHeight: height,
      tilesHorizontally: (flags & TILES_HORIZONTALLY) !== 0,
      tilesVertically: (flags & TILES_VERTICALLY) !== 0,
    };
  }
  return atlases;
}
