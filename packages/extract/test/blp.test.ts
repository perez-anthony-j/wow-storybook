import { describe, expect, it } from "vitest";
import { decodeBlp } from "../src/blp.ts";
import { BlpFormatError } from "../src/errors.ts";

const DATA_OFFSET = 1172;

interface BlpSpec {
  encoding: number;
  alphaSize: number;
  format: number;
  width: number;
  height: number;
  palette?: readonly (readonly [number, number, number])[];
  data: readonly number[];
}

function makeBlp(spec: BlpSpec): Uint8Array {
  const file = Buffer.alloc(DATA_OFFSET + spec.data.length);
  file.write("BLP2", 0, "latin1");
  file.writeUInt32LE(1, 4);
  file.writeUInt8(spec.encoding, 8);
  file.writeUInt8(spec.alphaSize, 9);
  file.writeUInt8(spec.format, 10);
  file.writeUInt32LE(spec.width, 12);
  file.writeUInt32LE(spec.height, 16);
  file.writeUInt32LE(DATA_OFFSET, 20);
  file.writeUInt32LE(spec.data.length, 84);
  (spec.palette ?? []).forEach(([red, green, blue], entry) => {
    file.set([blue, green, red, 0], 148 + entry * 4);
  });
  file.set(spec.data, DATA_OFFSET);
  return file;
}

function pixels(rgba: Uint8Array): number[][] {
  const out: number[][] = [];
  for (let offset = 0; offset < rgba.length; offset += 4) {
    out.push([...rgba.subarray(offset, offset + 4)]);
  }
  return out;
}

const RED_565 = [0x00, 0xf8];
const BLUE_565 = [0x1f, 0x00];
const SELECTORS_0123 = [0b11100100, 0, 0, 0];
const PALETTE = [
  [10, 20, 30],
  [40, 50, 60],
] as const;

describe("decodeBlp", () => {
  it("decodes a palettised image without alpha as opaque", () => {
    const blp = makeBlp({ encoding: 1, alphaSize: 0, format: 8, width: 2, height: 1, palette: PALETTE, data: [1, 0] });
    expect(decodeBlp(blp)).toEqual({
      width: 2,
      height: 1,
      rgba: Uint8Array.from([40, 50, 60, 255, 10, 20, 30, 255]),
    });
  });

  it.each([
    { alphaSize: 1, alpha: [0b00000101], expected: [255, 0, 255, 0] },
    { alphaSize: 4, alpha: [0xf0, 0x38], expected: [0, 255, 136, 51] },
    { alphaSize: 8, alpha: [1, 2, 3, 250], expected: [1, 2, 3, 250] },
  ])("reads $alphaSize-bit alpha that follows the palette indices", ({ alphaSize, alpha, expected }) => {
    const blp = makeBlp({
      encoding: 1,
      alphaSize,
      format: 8,
      width: 4,
      height: 1,
      palette: PALETTE,
      data: [0, 0, 0, 0, ...alpha],
    });
    expect(pixels(decodeBlp(blp).rgba).map((pixel) => pixel[3])).toEqual(expected);
  });

  it("reorders uncompressed BGRA pixels to RGBA", () => {
    const blp = makeBlp({ encoding: 3, alphaSize: 8, format: 8, width: 1, height: 2, data: [3, 2, 1, 4, 7, 6, 5, 8] });
    expect([...decodeBlp(blp).rgba]).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it("interpolates two extra colours in a DXT1 block whose first colour is the larger", () => {
    const blp = makeBlp({
      encoding: 2,
      alphaSize: 0,
      format: 0,
      width: 4,
      height: 1,
      data: [...RED_565, ...BLUE_565, ...SELECTORS_0123],
    });
    expect(pixels(decodeBlp(blp).rgba)).toEqual([
      [255, 0, 0, 255],
      [0, 0, 255, 255],
      [170, 0, 85, 255],
      [85, 0, 170, 255],
    ]);
  });

  it("uses the midpoint and a transparent fourth colour in a DXT1 block with alpha whose first colour is the smaller", () => {
    const blp = makeBlp({
      encoding: 2,
      alphaSize: 1,
      format: 0,
      width: 4,
      height: 1,
      data: [...BLUE_565, ...RED_565, ...SELECTORS_0123],
    });
    expect(pixels(decodeBlp(blp).rgba)).toEqual([
      [0, 0, 255, 255],
      [255, 0, 0, 255],
      [127, 0, 127, 255],
      [0, 0, 0, 0],
    ]);
  });

  it("keeps the fourth colour opaque black in a DXT1 texture without alpha", () => {
    const blp = makeBlp({
      encoding: 2,
      alphaSize: 0,
      format: 0,
      width: 4,
      height: 1,
      data: [...BLUE_565, ...RED_565, ...SELECTORS_0123],
    });
    expect(pixels(decodeBlp(blp).rgba)[3]).toEqual([0, 0, 0, 255]);
  });

  it("reads explicit 4-bit alpha and always interpolates colours in DXT3", () => {
    const blp = makeBlp({
      encoding: 2,
      alphaSize: 4,
      format: 1,
      width: 4,
      height: 1,
      data: [0xf0, 0x38, 0, 0, 0, 0, 0, 0, ...BLUE_565, ...RED_565, ...SELECTORS_0123],
    });
    expect(pixels(decodeBlp(blp).rgba)).toEqual([
      [0, 0, 255, 0],
      [255, 0, 0, 255],
      [85, 0, 170, 136],
      [170, 0, 85, 51],
    ]);
  });

  it("interpolates six alpha steps in DXT5 when the first alpha is the larger", () => {
    const blp = makeBlp({
      encoding: 2,
      alphaSize: 8,
      format: 7,
      width: 4,
      height: 1,
      data: [255, 0, 0b10001000, 0b00001110, 0, 0, 0, 0, ...RED_565, ...BLUE_565, 0, 0, 0, 0],
    });
    expect(pixels(decodeBlp(blp).rgba).map((pixel) => pixel[3])).toEqual([255, 0, 219, 36]);
  });

  it("interpolates four alpha steps and adds 0 and 255 in DXT5 when the first alpha is the smaller", () => {
    const blp = makeBlp({
      encoding: 2,
      alphaSize: 8,
      format: 7,
      width: 4,
      height: 1,
      data: [50, 100, 0b10010010, 0b00001111, 0, 0, 0, 0, ...RED_565, ...BLUE_565, 0, 0, 0, 0],
    });
    expect(pixels(decodeBlp(blp).rgba).map((pixel) => pixel[3])).toEqual([60, 60, 0, 255]);
  });

  it("crops block pixels that fall outside an image whose size is not a multiple of four", () => {
    const blp = makeBlp({
      encoding: 2,
      alphaSize: 0,
      format: 0,
      width: 5,
      height: 2,
      data: [...RED_565, ...BLUE_565, 0, 0, 0, 0, ...RED_565, ...BLUE_565, 0x55, 0x55, 0x55, 0x55],
    });
    const decoded = decodeBlp(blp);
    expect(decoded.rgba.length).toBe(5 * 2 * 4);
    expect(pixels(decoded.rgba).map((pixel) => pixel[2])).toEqual([0, 0, 0, 0, 255, 0, 0, 0, 0, 255]);
  });

  it("decodes a view that does not start at the beginning of its buffer", () => {
    const blp = makeBlp({ encoding: 3, alphaSize: 8, format: 8, width: 1, height: 1, data: [3, 2, 1, 4] });
    const padded = new Uint8Array(blp.length + 7);
    padded.set(blp, 7);
    expect([...decodeBlp(padded.subarray(7)).rgba]).toEqual([1, 2, 3, 4]);
  });

  it("rejects a file that is not BLP2", () => {
    const blp = makeBlp({ encoding: 3, alphaSize: 8, format: 8, width: 1, height: 1, data: [0, 0, 0, 0] });
    blp.set([0x42, 0x4c, 0x50, 0x31], 0);
    expect(() => decodeBlp(blp)).toThrow(BlpFormatError);
    expect(() => decodeBlp(Uint8Array.from([1, 2, 3]))).toThrow(BlpFormatError);
  });

  it("names the encoding it cannot read", () => {
    const blp = makeBlp({ encoding: 2, alphaSize: 8, format: 11, width: 4, height: 4, data: [] });
    expect(() => decodeBlp(blp)).toThrow("unsupported encoding 2 with pixel format 11");
  });
});
