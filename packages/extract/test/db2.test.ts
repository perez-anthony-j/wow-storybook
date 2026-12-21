import { describe, expect, it } from "vitest";
import { readDb2 } from "../src/db2.ts";
import { Db2FormatError } from "../src/errors.ts";
import { buildDb2, type Column } from "./db2-fixture.ts";

describe("readDb2", () => {
  const recordSize = 10;
  const strings = "\0ONE\0First\0TWO\0Second\0";
  const pointer = (row: number, byte: number, tableIndex: number, total: number, firstRecord: number): number =>
    tableIndex + (total - firstRecord) * recordSize - (row * recordSize + byte);
  const columns: Column[] = [
    { bits: 32, type: 0 },
    { bits: 32, type: 0 },
    { bits: 3, type: 3, pallet: [10, 20, 30] },
    { bits: 5, type: 1 },
  ];
  const buffer = buildDb2(
    columns,
    [
      {
        key: 0n,
        rows: [
          [pointer(0, 0, 1, 3, 0), pointer(0, 4, 5, 3, 0), 2, 7],
          [pointer(1, 0, 11, 3, 0), pointer(1, 4, 15, 3, 0), 1, 9],
        ],
        strings,
        ids: [100, 200],
        copies: [[300, 100]],
      },
      { key: 99n, rows: [[0, 0, 0, 0]], strings: "\0", ids: [400], copies: [] },
    ],
    recordSize,
  );

  it("reads strings, pallet and bitpacked columns, and copy rows, skipping encrypted sections", () => {
    expect(readDb2(buffer, [0, 1])).toEqual([
      { id: 100, values: ["ONE", "First", 30, 7] },
      { id: 200, values: ["TWO", "Second", 20, 9] },
      { id: 300, values: ["ONE", "First", 30, 7] },
    ]);
  });

  it("takes each row's ID from the ID column when the table has no ID list", () => {
    const size = 8;
    const inline = buildDb2(
      [
        { bits: 32, type: 0 },
        { bits: 16, type: 0 },
        { bits: 16, type: 0 },
      ],
      [{ key: 0n, rows: [[1 + 2 * size, 2009, 34], [6 + size, 2010, 17]], strings: "\0Name\0Next\0", ids: [], copies: [] }],
      size,
      0,
      1,
    );
    expect(readDb2(inline, [0])).toEqual([
      { id: 2009, values: ["Name", 2009, 34] },
      { id: 2010, values: ["Next", 2010, 17] },
    ]);
  });

  it("reads a signed column as a negative number", () => {
    const signed = buildDb2(
      [
        { bits: 8, type: 5 },
        { bits: 8, type: 5 },
      ],
      [{ key: 0n, rows: [[0xff, 0x7f]], strings: "\0", ids: [1], copies: [] }],
      2,
    );
    expect(readDb2(signed, [])).toEqual([{ id: 1, values: [-1, 127] }]);
  });

  it("rejects a copy row whose source is not in its section", () => {
    const dangling = buildDb2(
      [{ bits: 32, type: 0 }],
      [{ key: 0n, rows: [[1]], strings: "\0", ids: [100], copies: [[300, 999]] }],
      4,
    );
    expect(() => readDb2(dangling, [])).toThrow(new Db2FormatError("Copy row 300 refers to a row that is not in its section"));
  });

  it("rejects tables that use an offset map", () => {
    const sparse = buildDb2([{ bits: 32, type: 0 }], [{ key: 0n, rows: [[1]], strings: "\0", ids: [1], copies: [] }], 4, 1 | 4);
    expect(() => readDb2(sparse, [])).toThrow(Db2FormatError);
  });

  it("rejects data that is not a WDC5 table", () => {
    expect(() => readDb2(Buffer.from("WDC3".padEnd(300, "\0")), [])).toThrow(Db2FormatError);
  });

  it("rejects storage types it does not decode", () => {
    const unsupported = buildDb2(
      [{ bits: 32, type: 2 }],
      [{ key: 0n, rows: [[1]], strings: "\0", ids: [1], copies: [] }],
      4,
    );
    expect(() => readDb2(unsupported, [])).toThrow(Db2FormatError);
  });
});
