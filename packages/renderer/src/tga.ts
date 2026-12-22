export interface DecodedImage {
  width: number;
  height: number;
  rgba: Uint8ClampedArray<ArrayBuffer>;
}

export class TgaFormatError extends Error {
  constructor(reason: string) {
    super(`Cannot decode TGA image: ${reason}`);
    this.name = "TgaFormatError";
  }
}

const HEADER_SIZE = 18;
const TRUE_COLOR = 2;
const GREYSCALE = 3;
const RLE_TRUE_COLOR = 10;
const RLE_GREYSCALE = 11;
const TOP_ORIGIN = 0x20;

/**
 * Decodes a true-colour (24 or 32 bits) or 8-bit greyscale TGA image,
 * uncompressed or run-length encoded, to 8-bit RGBA with rows top to bottom.
 *
 * @throws TgaFormatError when the image is colour-mapped, uses another pixel depth, or is truncated.
 */
export function decodeTga(bytes: Uint8Array): DecodedImage {
  if (bytes.byteLength < HEADER_SIZE) throw new TgaFormatError("shorter than its header");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const imageType = view.getUint8(2);
  const width = view.getUint16(12, true);
  const height = view.getUint16(14, true);
  const bitsPerPixel = view.getUint8(16);
  const descriptor = view.getUint8(17);
  const greyscale = imageType === GREYSCALE || imageType === RLE_GREYSCALE;
  const compressed = imageType === RLE_TRUE_COLOR || imageType === RLE_GREYSCALE;
  if (!greyscale && imageType !== TRUE_COLOR && imageType !== RLE_TRUE_COLOR) throw new TgaFormatError(`unsupported image type ${imageType}`);
  if (view.getUint8(1) !== 0) throw new TgaFormatError("colour-mapped images are not supported");
  const bytesPerPixel = bitsPerPixel / 8;
  if (greyscale ? bitsPerPixel !== 8 : bitsPerPixel !== 24 && bitsPerPixel !== 32) {
    throw new TgaFormatError(`unsupported pixel depth ${bitsPerPixel}`);
  }
  const count = width * height;
  const pixels = new Uint8Array(count * bytesPerPixel);
  let source = HEADER_SIZE + view.getUint8(0);
  const take = (length: number): Uint8Array => {
    if (source + length > bytes.byteLength) throw new TgaFormatError("pixel data is truncated");
    const chunk = bytes.subarray(source, source + length);
    source += length;
    return chunk;
  };
  if (compressed) {
    for (let written = 0; written < count; ) {
      const packet = take(1)[0] ?? 0;
      const length = Math.min((packet & 0x7f) + 1, count - written);
      if (packet & 0x80) {
        const pixel = take(bytesPerPixel);
        for (let i = 0; i < length; i += 1) pixels.set(pixel, (written + i) * bytesPerPixel);
      } else {
        pixels.set(take(length * bytesPerPixel), written * bytesPerPixel);
      }
      written += length;
    }
  } else {
    pixels.set(take(count * bytesPerPixel));
  }
  const rgba = new Uint8ClampedArray(count * 4);
  const topOrigin = (descriptor & TOP_ORIGIN) !== 0;
  for (let pixel = 0; pixel < count; pixel += 1) {
    const row = Math.floor(pixel / width);
    const target = ((topOrigin ? row : height - 1 - row) * width + (pixel % width)) * 4;
    const at = pixel * bytesPerPixel;
    if (greyscale) {
      const value = pixels[at] ?? 0;
      rgba.set([value, value, value, 255], target);
    } else {
      rgba.set([pixels[at + 2] ?? 0, pixels[at + 1] ?? 0, pixels[at] ?? 0, bytesPerPixel === 4 ? (pixels[at + 3] ?? 0) : 255], target);
    }
  }
  return { width, height, rgba };
}
