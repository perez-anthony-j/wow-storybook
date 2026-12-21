import { describe, expect, it } from "vitest";
import { parseGlobalStrings } from "../src/global-strings.ts";
import { buildDb2 } from "./db2-fixture.ts";

describe("parseGlobalStrings", () => {
  it("maps each tag to its text", () => {
    const strings = "\0GREETING\0Hello\0FAREWELL\0Bye\0";
    const rs = 8;
    const pointer = (row: number, byte: number, index: number): number => index + 2 * rs - (row * rs + byte);
    const data = buildDb2(
      [
        { bits: 32, type: 0 },
        { bits: 32, type: 0 },
      ],
      [
        {
          key: 0n,
          rows: [
            [pointer(0, 0, 1), pointer(0, 4, 10)],
            [pointer(1, 0, 16), pointer(1, 4, 25)],
          ],
          strings,
          ids: [5, 6],
          copies: [],
        },
      ],
      rs,
    );
    expect(parseGlobalStrings(data)).toEqual({ GREETING: "Hello", FAREWELL: "Bye" });
  });
});
