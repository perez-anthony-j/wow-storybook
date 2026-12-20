/** The font a FontString renders with, matching the engine's `FontSpec`. */
export interface FontSpec {
  readonly path: string;
  readonly height: number;
  readonly flags: string;
}

/** Measures one line of text, matching the engine's `TextMeasurer`. */
export interface TextMeasurer {
  measureWidth(text: string, font: FontSpec): number;
}

export interface FontFaceSource {
  family: string;
  url: string;
}

const SERIF = '"Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif';
const SANS = '"Liberation Sans", Arial, Helvetica, sans-serif';

/** Maps a WoW font path to a CSS font-family stack with system fallbacks. */
export function defaultFontFamilyFor(font: FontSpec): string {
  const path = font.path.toLowerCase();
  if (path.includes("frizqt")) return `"Friz Quadrata TT", ${SERIF}`;
  if (path.includes("arialn")) return `"Arial Narrow", "Liberation Sans Narrow", ${SANS}`;
  if (path.includes("morpheus")) return `"Morpheus", ${SERIF}`;
  if (path.includes("skurri")) return `"Skurri", Impact, "Arial Black", sans-serif`;
  return `"Friz Quadrata TT", ${SANS}`;
}

/** Measures text with canvas `measureText`, so widths match what the browser paints. */
export function createDomTextMeasurer(fontFamilyFor: (font: FontSpec) => string): TextMeasurer {
  const context = document.createElement("canvas").getContext("2d");
  if (context === null) throw new Error("2d canvas context unavailable");
  return {
    measureWidth(text, font) {
      const weight = font.flags.includes("THICK") ? "bold " : "";
      context.font = `${weight}${font.height}px ${fontFamilyFor(font)}`;
      return context.measureText(text).width;
    },
  };
}

/** Registers font files with the document and waits until they are usable. */
export async function loadFontFaces(sources: readonly FontFaceSource[]): Promise<void> {
  const faces = sources.map((source) => new FontFace(source.family, `url(${JSON.stringify(source.url)})`));
  await Promise.all(faces.map((face) => face.load()));
  for (const face of faces) document.fonts.add(face);
}
