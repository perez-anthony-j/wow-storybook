import { describe, expect, it } from "vitest";
import { TgaFormatError, decodeTga } from "../src/tga.ts";

function tga(imageType: number, bitsPerPixel: number, descriptor: number, pixels: number[], idLength = 0): Uint8Array {
  const header = [idLength, 0, imageType, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 2, 0, bitsPerPixel, descriptor];
  return Uint8Array.from([...header, ...new Array<number>(idLength).fill(7), ...pixels]);
}

const RED = [255, 0, 0, 255];
const GREEN = [0, 255, 0, 255];
const BLUE = [0, 0, 255, 255];
const CLEAR_WHITE = [255, 255, 255, 0];

describe("decodeTga", () => {
  it("decodes uncompressed 32-bit BGRA stored bottom row first", () => {
    const image = decodeTga(tga(2, 32, 0x08, [0, 0, 255, 255, 0, 255, 0, 255, 255, 0, 0, 255, 255, 255, 255, 0]));
    expect(image.width).toBe(2);
    expect(image.height).toBe(2);
    expect([...image.rgba]).toEqual([...BLUE, ...CLEAR_WHITE, ...RED, ...GREEN]);
  });

  it("decodes uncompressed 24-bit BGR stored top row first, as opaque", () => {
    const image = decodeTga(tga(2, 24, 0x20, [0, 0, 255, 0, 255, 0, 255, 0, 0, 0, 0, 0]));
    expect([...image.rgba]).toEqual([...RED, ...GREEN, ...BLUE, 0, 0, 0, 255]);
  });

  it("skips the image ID field", () => {
    const image = decodeTga(tga(2, 24, 0x20, [0, 0, 255, 0, 255, 0, 255, 0, 0, 0, 0, 0], 3));
    expect([...image.rgba.subarray(0, 4)]).toEqual(RED);
  });

  it("decodes 8-bit greyscale", () => {
    const image = decodeTga(tga(3, 8, 0x20, [0, 64, 128, 255]));
    expect([...image.rgba]).toEqual([0, 0, 0, 255, 64, 64, 64, 255, 128, 128, 128, 255, 255, 255, 255, 255]);
  });

  it("decodes run-length packets and raw packets in true colour", () => {
    const image = decodeTga(tga(10, 32, 0x28, [0x81, 0, 0, 255, 255, 0x01, 0, 255, 0, 255, 255, 0, 0, 255]));
    expect([...image.rgba]).toEqual([...RED, ...RED, ...GREEN, ...BLUE]);
  });

  it("decodes run-length greyscale with a run that crosses rows", () => {
    const image = decodeTga(tga(11, 8, 0x20, [0x82, 10, 0x00, 20]));
    expect([...image.rgba]).toEqual([10, 10, 10, 255, 10, 10, 10, 255, 10, 10, 10, 255, 20, 20, 20, 255]);
  });

  it("refuses colour-mapped images and truncated data", () => {
    expect(() => decodeTga(tga(1, 8, 0, [0, 0, 0, 0]))).toThrow(TgaFormatError);
    expect(() => decodeTga(tga(2, 32, 0x08, [0, 0, 255]))).toThrow(TgaFormatError);
    expect(() => decodeTga(Uint8Array.from([0, 0, 2]))).toThrow(TgaFormatError);
  });
});
