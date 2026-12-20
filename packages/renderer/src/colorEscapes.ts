export interface TextSegment {
  text: string;
  color: string | null;
}

const HEX_DIGITS = /^[0-9a-fA-F]{8}$/;

function cssColor(argb: string): string {
  const alpha = parseInt(argb.slice(0, 2), 16) / 255;
  const red = parseInt(argb.slice(2, 4), 16);
  const green = parseInt(argb.slice(4, 6), 16);
  const blue = parseInt(argb.slice(6, 8), 16);
  return `rgba(${red}, ${green}, ${blue}, ${Math.round(alpha * 1000) / 1000})`;
}

/**
 * Splits WoW markup into coloured runs. `|cAARRGGBB` starts a colour, `|r`
 * ends it, `|n` becomes a newline and `||` a literal pipe.
 */
export function parseColorEscapes(text: string): TextSegment[] {
  const segments: TextSegment[] = [];
  let color: string | null = null;
  let buffer = "";
  const flush = (): void => {
    if (buffer !== "") segments.push({ text: buffer, color });
    buffer = "";
  };
  let i = 0;
  while (i < text.length) {
    const char = text.charAt(i);
    const next = text.charAt(i + 1);
    if (char !== "|") {
      buffer += char;
      i += 1;
    } else if (next === "|") {
      buffer += "|";
      i += 2;
    } else if (next === "n") {
      buffer += "\n";
      i += 2;
    } else if (next === "r") {
      flush();
      color = null;
      i += 2;
    } else if ((next === "c" || next === "C") && HEX_DIGITS.test(text.slice(i + 2, i + 10))) {
      flush();
      color = cssColor(text.slice(i + 2, i + 10));
      i += 10;
    } else {
      buffer += char;
      i += 1;
    }
  }
  flush();
  return segments;
}
