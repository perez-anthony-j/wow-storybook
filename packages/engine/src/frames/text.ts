/** The font a FontString renders with, as passed to `FontString:SetFont`. */
export interface FontSpec {
  readonly path: string;
  readonly height: number;
  readonly flags: string;
}

/**
 * Measures the advance width of one line of text in the font's own units.
 * The browser supplies real font metrics; tests use `fakeTextMeasurer`.
 */
export interface TextMeasurer {
  measureWidth(text: string, font: FontSpec): number;
}

/** Every character is half the font height wide. */
export const fakeTextMeasurer: TextMeasurer = {
  measureWidth: (text, font) => ([...text].length * font.height) / 2,
};

export interface TextLayoutOptions {
  readonly maxWidth: number | null;
  readonly wordWrap: boolean;
  readonly maxLines: number;
  readonly spacing: number;
}

export interface TextLayout {
  readonly lineWidths: readonly number[];
  readonly width: number;
  readonly height: number;
}

function wrapParagraph(measurer: TextMeasurer, font: FontSpec, paragraph: string, maxWidth: number): number[] {
  const widths: number[] = [];
  let line = "";
  for (const word of paragraph.split(" ")) {
    const candidate = line === "" ? word : `${line} ${word}`;
    if (line === "" || measurer.measureWidth(candidate, font) <= maxWidth) {
      line = candidate;
    } else {
      widths.push(measurer.measureWidth(line, font));
      line = word;
    }
  }
  widths.push(measurer.measureWidth(line, font));
  return widths;
}

export function layoutText(measurer: TextMeasurer, text: string, font: FontSpec, options: TextLayoutOptions): TextLayout {
  if (text === "") return { lineWidths: [], width: 0, height: 0 };
  const { maxWidth } = options;
  let lineWidths = text.split("\n").flatMap((paragraph) => {
    if (maxWidth === null) return [measurer.measureWidth(paragraph, font)];
    if (!options.wordWrap) return [Math.min(measurer.measureWidth(paragraph, font), maxWidth)];
    return wrapParagraph(measurer, font, paragraph, maxWidth);
  });
  if (options.maxLines > 0) lineWidths = lineWidths.slice(0, options.maxLines);
  const lines = lineWidths.length;
  return {
    lineWidths,
    width: Math.max(...lineWidths),
    height: lines * font.height + (lines - 1) * options.spacing,
  };
}
