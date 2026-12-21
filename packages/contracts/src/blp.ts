/** A texture that is not BLP2 or uses an encoding {@link decodeBlp} does not read. */
export class BlpFormatError extends Error {
  constructor(reason: string) {
    super(`Cannot decode BLP texture: ${reason}`);
    this.name = "BlpFormatError";
  }
}

export interface DecodedBlp {
  width: number;
  height: number;
  rgba: Uint8Array;
}

const MAGIC = 0x32504c42;
const HEADER_SIZE = 148;
const PALETTE_OFFSET = HEADER_SIZE;
const FIRST_MIP_OFFSET = 20;

const ENCODING_PALETTE = 1;
const ENCODING_DXT = 2;
const ENCODING_BGRA = 3;

const DXT1 = 0;
const DXT3 = 1;
const DXT5 = 7;

function expand5(value: number): number {
  return (value << 3) | (value >> 2);
}

function expand6(value: number): number {
  return (value << 2) | (value >> 4);
}

function blockColors(view: DataView, offset: number, threeColorMode: boolean, punchThrough: boolean): Uint8Array {
  const first = view.getUint16(offset, true);
  const second = view.getUint16(offset + 2, true);
  const colors = new Uint8Array(16).fill(255);
  const data = new DataView(colors.buffer);
  data.setUint8(0, expand5(first >> 11));
  data.setUint8(1, expand6((first >> 5) & 63));
  data.setUint8(2, expand5(first & 31));
  data.setUint8(4, expand5(second >> 11));
  data.setUint8(5, expand6((second >> 5) & 63));
  data.setUint8(6, expand5(second & 31));
  for (let channel = 0; channel < 3; channel += 1) {
    const a = data.getUint8(channel);
    const b = data.getUint8(4 + channel);
    if (first > second || !threeColorMode) {
      data.setUint8(8 + channel, Math.round((2 * a + b) / 3));
      data.setUint8(12 + channel, Math.round((a + 2 * b) / 3));
    } else {
      data.setUint8(8 + channel, (a + b) >> 1);
      data.setUint8(12 + channel, 0);
    }
  }
  if (threeColorMode && punchThrough && first <= second) {
    data.setUint8(15, 0);
  }
  return colors;
}

function interpolatedAlpha(view: DataView, offset: number): Uint8Array {
  const first = view.getUint8(offset);
  const second = view.getUint8(offset + 1);
  const steps = first > second ? 7 : 5;
  const alphas = Uint8Array.from([first, second, 0, 0, 0, 0, 0, 255]);
  for (let step = 1; step < steps; step += 1) {
    alphas.set([Math.round(((steps - step) * first + step * second) / steps)], step + 1);
  }
  return alphas;
}

function decodeDxt(view: DataView, offset: number, width: number, height: number, format: number, alphaSize: number): Uint8Array {
  const rgba = new Uint8Array(width * height * 4);
  const out = new DataView(rgba.buffer);
  const blockSize = format === DXT1 ? 8 : 16;
  const columns = Math.ceil(width / 4);
  const rows = Math.ceil(height / 4);
  for (let blockY = 0; blockY < rows; blockY += 1) {
    for (let blockX = 0; blockX < columns; blockX += 1) {
      const block = offset + (blockY * columns + blockX) * blockSize;
      const colorBlock = format === DXT1 ? block : block + 8;
      const colors = new DataView(blockColors(view, colorBlock, format === DXT1, alphaSize > 0).buffer);
      const selectors = view.getUint32(colorBlock + 4, true);
      const alphas = format === DXT5 ? new DataView(interpolatedAlpha(view, block).buffer) : null;
      const alphaSelectors = format === DXT5 ? view.getBigUint64(block, true) >> 16n : 0n;
      for (let pixel = 0; pixel < 16; pixel += 1) {
        const x = blockX * 4 + (pixel & 3);
        const y = blockY * 4 + (pixel >> 2);
        if (x >= width || y >= height) {
          continue;
        }
        const target = (y * width + x) * 4;
        out.setUint32(target, colors.getUint32(((selectors >>> (pixel * 2)) & 3) * 4));
        if (format === DXT3) {
          const nibble = (view.getUint8(block + (pixel >> 1)) >> ((pixel & 1) * 4)) & 15;
          out.setUint8(target + 3, nibble * 17);
        } else if (alphas !== null) {
          out.setUint8(target + 3, alphas.getUint8(Number((alphaSelectors >> BigInt(pixel * 3)) & 7n)));
        }
      }
    }
  }
  return rgba;
}

function paletteAlpha(view: DataView, offset: number, pixel: number, alphaSize: number): number {
  if (alphaSize === 1) {
    return ((view.getUint8(offset + (pixel >> 3)) >> (pixel & 7)) & 1) * 255;
  }
  if (alphaSize === 4) {
    return ((view.getUint8(offset + (pixel >> 1)) >> ((pixel & 1) * 4)) & 15) * 17;
  }
  if (alphaSize === 8) {
    return view.getUint8(offset + pixel);
  }
  return 255;
}

function decodePalette(view: DataView, offset: number, width: number, height: number, alphaSize: number): Uint8Array {
  const count = width * height;
  const rgba = new Uint8Array(count * 4);
  const out = new DataView(rgba.buffer);
  for (let pixel = 0; pixel < count; pixel += 1) {
    const entry = PALETTE_OFFSET + view.getUint8(offset + pixel) * 4;
    out.setUint8(pixel * 4, view.getUint8(entry + 2));
    out.setUint8(pixel * 4 + 1, view.getUint8(entry + 1));
    out.setUint8(pixel * 4 + 2, view.getUint8(entry));
    out.setUint8(pixel * 4 + 3, paletteAlpha(view, offset + count, pixel, alphaSize));
  }
  return rgba;
}

function decodeBgra(view: DataView, offset: number, width: number, height: number): Uint8Array {
  const count = width * height;
  const rgba = new Uint8Array(count * 4);
  const out = new DataView(rgba.buffer);
  for (let pixel = 0; pixel < count; pixel += 1) {
    const source = offset + pixel * 4;
    out.setUint8(pixel * 4, view.getUint8(source + 2));
    out.setUint8(pixel * 4 + 1, view.getUint8(source + 1));
    out.setUint8(pixel * 4 + 2, view.getUint8(source));
    out.setUint8(pixel * 4 + 3, view.getUint8(source + 3));
  }
  return rgba;
}

/**
 * Decodes the largest image of a BLP2 texture to 8-bit RGBA, rows top to bottom.
 *
 * @throws BlpFormatError when the file is not BLP2 or uses an encoding this decoder does not read.
 */
export function decodeBlp(blp: Uint8Array): DecodedBlp {
  const view = new DataView(blp.buffer, blp.byteOffset, blp.byteLength);
  if (blp.byteLength < HEADER_SIZE || view.getUint32(0, true) !== MAGIC) {
    throw new BlpFormatError("not a BLP2 file");
  }
  const encoding = view.getUint8(8);
  const alphaSize = view.getUint8(9);
  const format = view.getUint8(10);
  const width = view.getUint32(12, true);
  const height = view.getUint32(16, true);
  const offset = view.getUint32(FIRST_MIP_OFFSET, true);
  if (encoding === ENCODING_PALETTE) {
    return { width, height, rgba: decodePalette(view, offset, width, height, alphaSize) };
  }
  if (encoding === ENCODING_BGRA) {
    return { width, height, rgba: decodeBgra(view, offset, width, height) };
  }
  if (encoding === ENCODING_DXT && (format === DXT1 || format === DXT3 || format === DXT5)) {
    return { width, height, rgba: decodeDxt(view, offset, width, height, format, alphaSize) };
  }
  throw new BlpFormatError(`unsupported encoding ${encoding} with pixel format ${format}`);
}
