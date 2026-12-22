import type { Color } from "@wow-storybook/contracts";
import { checkColor, checkEnum, checkNumber, colorResult, optionalString, type ColorResult } from "./args.ts";
import { WidgetError } from "./errors.ts";
import type { Font } from "./fontobject.ts";
import type { FontSpec } from "./text.ts";

export const JUSTIFY_H = ["LEFT", "CENTER", "RIGHT"] as const;
export const JUSTIFY_V = ["TOP", "MIDDLE", "BOTTOM"] as const;

export type JustifyH = (typeof JUSTIFY_H)[number];
export type JustifyV = (typeof JUSTIFY_V)[number];

const WHITE: Color = { r: 1, g: 1, b: 1, a: 1 };
const NO_SHADOW: Color = { r: 0, g: 0, b: 0, a: 0 };

/**
 * What a FontString, an EditBox or a Font object says about its text. Each
 * value is either set on the object itself or comes from the font object it
 * was given with `SetFontObject`, which is read each time, so a change to
 * that font object shows up here. Values set on the object win over the font
 * object's; a value neither sets falls back to the owner's default.
 */
export class FontProperties {
  private ownFont: FontSpec | null = null;
  private ownColor: Color | null = null;
  private ownShadowColor: Color | null = null;
  private ownShadowOffset: readonly [x: number, y: number] | null = null;
  private ownJustifyH: JustifyH | null = null;
  private ownJustifyV: JustifyV | null = null;
  private ownSpacing: number | null = null;
  private inherited: Font | null = null;
  private readonly defaultJustifyH: JustifyH;

  constructor(defaultJustifyH: JustifyH) {
    this.defaultJustifyH = defaultJustifyH;
  }

  private lookup<T>(pick: (properties: FontProperties) => T | null): T | null {
    return pick(this) ?? this.inherited?.style.lookup(pick) ?? null;
  }

  get object(): Font | null {
    return this.inherited;
  }

  setObject(font: Font | null): void {
    this.inherited = font;
  }

  font(): FontSpec | null {
    return this.lookup((properties) => properties.ownFont);
  }

  setFont(owner: string, path: unknown, height: unknown, flags: unknown): void {
    const usage = `Usage: ${owner}:SetFont(font, height, flags)`;
    if (typeof path !== "string") throw new WidgetError(usage);
    this.ownFont = { path, height: checkNumber(height, usage), flags: optionalString(flags, usage) ?? "" };
  }

  /** Keeps the font file and flags and changes the height; there must be a font. */
  setFontHeight(owner: string, method: string, height: unknown): void {
    const font = this.font();
    if (font === null) throw new WidgetError(`${owner}:${method}(): Font not set`);
    this.ownFont = { ...font, height: checkNumber(height, `Usage: ${owner}:${method}(height)`) };
  }

  color(): Color {
    return this.lookup((properties) => properties.ownColor) ?? WHITE;
  }

  setColor(owner: string, args: readonly unknown[]): void {
    this.ownColor = checkColor(args, `Usage: ${owner}:SetTextColor(r, g, b [, a])`);
  }

  colorResult(): ColorResult {
    return colorResult(this.color());
  }

  shadowColor(): Color {
    return this.lookup((properties) => properties.ownShadowColor) ?? NO_SHADOW;
  }

  setShadowColor(owner: string, args: readonly unknown[]): void {
    this.ownShadowColor = checkColor(args, `Usage: ${owner}:SetShadowColor(r, g, b [, a])`);
  }

  shadowOffset(): readonly [x: number, y: number] {
    return this.lookup((properties) => properties.ownShadowOffset) ?? [0, 0];
  }

  setShadowOffset(owner: string, x: unknown, y: unknown): void {
    const usage = `Usage: ${owner}:SetShadowOffset(x, y)`;
    this.ownShadowOffset = [checkNumber(x, usage), checkNumber(y, usage)];
  }

  justifyH(): JustifyH {
    return this.lookup((properties) => properties.ownJustifyH) ?? this.defaultJustifyH;
  }

  setJustifyH(owner: string, justify: unknown): void {
    this.ownJustifyH = checkEnum(justify, JUSTIFY_H, `Usage: ${owner}:SetJustifyH(justifyH)`);
  }

  justifyV(): JustifyV {
    return this.lookup((properties) => properties.ownJustifyV) ?? "MIDDLE";
  }

  setJustifyV(owner: string, justify: unknown): void {
    this.ownJustifyV = checkEnum(justify, JUSTIFY_V, `Usage: ${owner}:SetJustifyV(justifyV)`);
  }

  spacing(): number {
    return this.lookup((properties) => properties.ownSpacing) ?? 0;
  }

  setSpacing(owner: string, spacing: unknown): void {
    this.ownSpacing = checkNumber(spacing, `Usage: ${owner}:SetSpacing(spacing)`);
  }

  /** Takes the values `source` has now as this object's own and stops following its font object. */
  copy(source: FontProperties): void {
    this.ownFont = source.font();
    this.ownColor = source.lookup((properties) => properties.ownColor);
    this.ownShadowColor = source.lookup((properties) => properties.ownShadowColor);
    this.ownShadowOffset = source.lookup((properties) => properties.ownShadowOffset);
    this.ownJustifyH = source.lookup((properties) => properties.ownJustifyH);
    this.ownJustifyV = source.lookup((properties) => properties.ownJustifyV);
    this.ownSpacing = source.lookup((properties) => properties.ownSpacing);
    this.inherited = null;
  }
}
