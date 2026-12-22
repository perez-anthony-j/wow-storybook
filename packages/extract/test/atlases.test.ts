import { describe, expect, it } from "vitest";
import { parseAtlases } from "../src/atlases.ts";
import { buildDb2, type Column } from "./db2-fixture.ts";

const ATLAS_COLUMNS: Column[] = [32, 32, 32, 16, 16, 8].map((bits) => ({ bits, type: 0 }));
const MEMBER_COLUMNS: Column[] = [32, 32, 16, 16, 16, 16, 16, 16, 16, 16, 16, 16, 8, 8].map((bits) => ({ bits, type: 0 }));
const MEMBER_SIZE = 32;

function members(rows: (readonly [string, ...number[]])[]): Buffer {
  const strings = `\0${rows.map(([name]) => name).join("\0")}\0`;
  let at = 1;
  const records = rows.map(([name, ...values], row) => {
    const pointer = at + (rows.length - row) * MEMBER_SIZE;
    at += name.length + 1;
    return [pointer, ...values];
  });
  return buildDb2(MEMBER_COLUMNS, [{ key: 0n, rows: records, strings, ids: [], copies: [] }], MEMBER_SIZE, 0, 1);
}

describe("parseAtlases", () => {
  const sheets = buildDb2(
    ATLAS_COLUMNS,
    [{ key: 0n, rows: [[88, 878877, 0, 1024, 512, 1], [90, 900000, 0, 64, 64, 1]], strings: "\0\0", ids: [], copies: [] }],
    20,
    0,
    0,
  );

  it("keys each member by its lower-case name with its sheet, pixel rectangle, size and tiling", () => {
    const table = members([
      ["Timer-Frame", 2010, 88, 339, 17, 521, 860, 271, 288, 3518, 0, 0, 0, 0],
      ["_UI-Edge", 2011, 90, 64, 8, 0, 64, 8, 16, 3519, 32, 4, 4, 0],
      ["!UI-Side", 2012, 90, 8, 64, 16, 24, 0, 64, 3520, 0, 0, 2, 0],
      ["Orphan", 2013, 77, 1, 1, 0, 1, 0, 1, 3521, 0, 0, 0, 0],
    ]);
    expect(parseAtlases(sheets, table)).toEqual({
      "timer-frame": {
        file: 878877,
        sheetWidth: 1024,
        sheetHeight: 512,
        left: 521,
        right: 860,
        top: 271,
        bottom: 288,
        width: 339,
        height: 17,
        rawWidth: 339,
        rawHeight: 17,
        tilesHorizontally: false,
        tilesVertically: false,
      },
      "_ui-edge": {
        file: 900000,
        sheetWidth: 64,
        sheetHeight: 64,
        left: 0,
        right: 64,
        top: 8,
        bottom: 16,
        width: 32,
        height: 4,
        rawWidth: 64,
        rawHeight: 8,
        tilesHorizontally: true,
        tilesVertically: false,
      },
      "!ui-side": {
        file: 900000,
        sheetWidth: 64,
        sheetHeight: 64,
        left: 16,
        right: 24,
        top: 0,
        bottom: 64,
        width: 8,
        height: 64,
        rawWidth: 8,
        rawHeight: 64,
        tilesHorizontally: false,
        tilesVertically: true,
      },
    });
  });

  it("keeps the member with the highest ID of a name that appears more than once", () => {
    const table = members([
      ["Same", 5, 88, 10, 10, 0, 10, 0, 10, 1, 0, 0, 0, 0],
      ["SAME", 9, 88, 20, 20, 0, 20, 0, 20, 1, 0, 0, 0, 0],
      ["same", 7, 88, 30, 30, 0, 30, 0, 30, 1, 0, 0, 0, 0],
    ]);
    expect(parseAtlases(sheets, table)["same"]?.width).toBe(20);
  });
});
