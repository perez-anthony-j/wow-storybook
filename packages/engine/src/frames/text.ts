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

/**
 * One piece of FontString text after its escape sequences are read.
 * `color` is the eight hex digits after `|c`, alpha first. `link` is the data
 * between `|H` and `|h`. Inline `texture` and `atlas` sizes are the raw
 * height and width fields, 0 when absent.
 */
export type MarkupToken =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "color"; readonly argb: string }
  | { readonly kind: "colorEnd" }
  | { readonly kind: "lineBreak" }
  | { readonly kind: "linkStart"; readonly link: string }
  | { readonly kind: "linkEnd" }
  | { readonly kind: "texture"; readonly path: string; readonly height: number; readonly width: number }
  | { readonly kind: "atlas"; readonly name: string; readonly height: number; readonly width: number };

const HEX_COLOR = /^[0-9a-fA-F]{8}$/;

function sizeField(value: string | undefined): number {
  const parsed = Number(value);
  return value === undefined || Number.isNaN(parsed) ? 0 : parsed;
}

/** Splits text into plain runs and the client's `|` escape sequences. */
export function parseMarkup(text: string): MarkupToken[] {
  const tokens: MarkupToken[] = [];
  let run = "";
  const emit = (token: MarkupToken) => {
    if (run !== "") tokens.push({ kind: "text", text: run });
    run = "";
    tokens.push(token);
  };
  let i = 0;
  while (i < text.length) {
    const ch = text.charAt(i);
    if (ch === "\n") {
      emit({ kind: "lineBreak" });
      i += 1;
      continue;
    }
    if (ch !== "|") {
      run += ch;
      i += 1;
      continue;
    }
    const code = text.charAt(i + 1);
    const color = text.slice(i + 2, i + 10);
    const close = code === "H" || code === "T" || code === "A" ? text.indexOf(`|${code.toLowerCase()}`, i + 2) : -1;
    if (code === "|") {
      run += "|";
      i += 2;
    } else if (code === "n") {
      emit({ kind: "lineBreak" });
      i += 2;
    } else if (code === "c" && HEX_COLOR.test(color)) {
      emit({ kind: "color", argb: color });
      i += 10;
    } else if (code === "r") {
      emit({ kind: "colorEnd" });
      i += 2;
    } else if (code === "h") {
      emit({ kind: "linkEnd" });
      i += 2;
    } else if (code === "K" || code === "k") {
      i += 2;
    } else if (close !== -1) {
      const body = text.slice(i + 2, close);
      if (code === "H") {
        emit({ kind: "linkStart", link: body });
      } else {
        const [name = "", height, width] = body.split(":");
        const size = { height: sizeField(height), width: sizeField(width) };
        emit(code === "T" ? { kind: "texture", path: name, ...size } : { kind: "atlas", name, ...size });
      }
      i = close + 2;
    } else {
      run += "|";
      i += 1;
    }
  }
  if (run !== "") tokens.push({ kind: "text", text: run });
  return tokens;
}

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

type Atom = string | number;

function paragraphs(text: string, fontHeight: number): Atom[][] {
  let current: Atom[] = [];
  const result = [current];
  for (const token of parseMarkup(text)) {
    if (token.kind === "lineBreak") {
      current = [];
      result.push(current);
    } else if (token.kind === "text") current.push(...token.text);
    else if (token.kind === "texture" || token.kind === "atlas") current.push(token.width || token.height || fontHeight);
  }
  return result;
}

function measureAtoms(measurer: TextMeasurer, font: FontSpec, atoms: readonly Atom[]): number {
  let width = 0;
  let run = "";
  for (const atom of atoms) {
    if (typeof atom === "string") {
      run += atom;
    } else {
      width += atom;
      if (run !== "") width += measurer.measureWidth(run, font);
      run = "";
    }
  }
  return run === "" ? width : width + measurer.measureWidth(run, font);
}

function splitWords(atoms: readonly Atom[]): Atom[][] {
  let word: Atom[] = [];
  const words = [word];
  for (const atom of atoms) {
    if (atom === " ") {
      word = [];
      words.push(word);
    } else {
      word.push(atom);
    }
  }
  return words;
}

function wrapParagraph(measurer: TextMeasurer, font: FontSpec, paragraph: readonly Atom[], maxWidth: number): number[] {
  const measure = (atoms: readonly Atom[]) => measureAtoms(measurer, font, atoms);
  const widths: number[] = [];
  let line: Atom[] = [];
  for (const word of splitWords(paragraph)) {
    const candidate = line.length === 0 ? word : [...line, " ", ...word];
    if (line.length === 0 || measure(candidate) <= maxWidth) {
      line = candidate;
    } else {
      widths.push(measure(line));
      line = word;
    }
    while (line.length > 1 && measure(line) > maxWidth) {
      let cut = 1;
      while (cut + 1 < line.length && measure(line.slice(0, cut + 1)) <= maxWidth) cut += 1;
      widths.push(measure(line.slice(0, cut)));
      line = line.slice(cut);
    }
  }
  widths.push(measure(line));
  return widths;
}

/** Lays out FontString text, escape sequences included, the way the client sizes it. */
export function layoutText(measurer: TextMeasurer, text: string, font: FontSpec, options: TextLayoutOptions): TextLayout {
  if (text === "") return { lineWidths: [], width: 0, height: 0 };
  const { maxWidth } = options;
  let lineWidths = paragraphs(text, font.height).flatMap((paragraph) => {
    const width = measureAtoms(measurer, font, paragraph);
    if (maxWidth === null) return [width];
    if (!options.wordWrap) return [Math.min(width, maxWidth)];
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
