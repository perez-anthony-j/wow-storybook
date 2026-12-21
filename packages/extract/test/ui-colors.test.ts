import { describe, expect, it } from "vitest";
import { parseUiColors } from "../src/ui-colors.ts";
import { buildDb2 } from "./db2-fixture.ts";

describe("parseUiColors", () => {
  it("decodes ARGB into 0 to 1 channels and keeps the first row per name", () => {
    const rs = 8;
    const pointer = (row: number, index: number): number => index + 2 * rs - row * rs;
    const data = buildDb2(
      [
        { bits: 32, type: 0 },
        { bits: 32, type: 5 },
      ],
      [
        {
          key: 0n,
          rows: [
            [pointer(0, 1), 0xffff0000 | 0],
            [pointer(1, 5), 0x80000033],
          ],
          strings: "\0RED\0CLEAR_BLUE\0",
          ids: [1, 2],
          copies: [[3, 1]],
        },
      ],
      rs,
    );
    expect(parseUiColors(data)).toEqual([
      { baseTag: "RED", color: { r: 1, g: 0, b: 0, a: 1 } },
      { baseTag: "CLEAR_BLUE", color: { r: 0, g: 0, b: 0.2, a: 128 / 255 } },
    ]);
  });
});
