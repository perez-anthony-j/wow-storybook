import type { FontSpec, TextMeasurer } from "@wow-storybook/engine";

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

/** The client font files the families in {@link defaultFontFamilyFor} are loaded from. */
export const CLIENT_FONT_FILES: ReadonlyArray<readonly [family: string, file: string]> = [
  ["Friz Quadrata TT", "frizqt__.ttf"],
  ["Arial Narrow", "arialn.ttf"],
  ["Morpheus", "morpheus.ttf"],
  ["Skurri", "skurri.ttf"],
];

/**
 * Registers font files with the document and waits until they have loaded.
 * A file the server does not have is skipped, leaving its family to the
 * system fallbacks.
 */
export async function loadFontFaces(sources: readonly FontFaceSource[]): Promise<void> {
  const faces = sources.map((source) => new FontFace(source.family, `url(${JSON.stringify(source.url)})`));
  const loaded = await Promise.allSettled(faces.map((face) => face.load()));
  for (const result of loaded) {
    if (result.status === "fulfilled") document.fonts.add(result.value);
  }
}
