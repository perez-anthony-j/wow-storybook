import type { ColorResult } from "./args.ts";
import { WidgetError } from "./errors.ts";
import { FontProperties, type JustifyH, type JustifyV } from "./font.ts";
import { objectTypes, type ObjectTypes } from "./region.ts";
import type { FrameSystem } from "./system.ts";

const FONT_TYPES = objectTypes(null, "Font");

/**
 * A font object: a named bundle of font, colour, shadow, justification and
 * spacing that FontStrings, EditBoxes and Buttons take with `SetFontObject`
 * and other font objects inherit from. A named one is found by that name.
 */
export class Font {
  readonly style = new FontProperties("CENTER");
  private readonly system: FrameSystem;
  private readonly name: string | null;

  constructor(system: FrameSystem, name: string | null) {
    this.system = system;
    this.name = name;
    system.registerFont(this, name);
  }

  private label(): string {
    return this.name ?? "<unnamed>";
  }

  GetName(): string | null {
    return this.name;
  }

  GetObjectType(): string {
    return FONT_TYPES.type;
  }

  IsObjectType(type: unknown): boolean {
    return typeof type === "string" && FONT_TYPES.chain.some((candidate) => candidate.toLowerCase() === type.toLowerCase());
  }

  IsForbidden(): boolean {
    return false;
  }

  SetFont(path: unknown, height: unknown, flags?: unknown): boolean {
    this.style.setFont(this.label(), path, height, flags);
    this.system.invalidate();
    return true;
  }

  GetFont(): [path: string, height: number, flags: string] | null {
    const font = this.style.font();
    return font === null ? null : [font.path, font.height, font.flags];
  }

  SetTextColor(...args: unknown[]): void {
    this.style.setColor(this.label(), args);
  }

  GetTextColor(): ColorResult {
    return this.style.colorResult();
  }

  SetShadowColor(...args: unknown[]): void {
    this.style.setShadowColor(this.label(), args);
  }

  GetShadowColor(): ColorResult {
    const { r, g, b, a } = this.style.shadowColor();
    return [r, g, b, a];
  }

  SetShadowOffset(x: unknown, y: unknown): void {
    this.style.setShadowOffset(this.label(), x, y);
  }

  GetShadowOffset(): [x: number, y: number] {
    const [x, y] = this.style.shadowOffset();
    return [x, y];
  }

  SetJustifyH(justify: unknown): void {
    this.style.setJustifyH(this.label(), justify);
  }

  GetJustifyH(): JustifyH {
    return this.style.justifyH();
  }

  SetJustifyV(justify: unknown): void {
    this.style.setJustifyV(this.label(), justify);
  }

  GetJustifyV(): JustifyV {
    return this.style.justifyV();
  }

  SetSpacing(spacing: unknown): void {
    this.style.setSpacing(this.label(), spacing);
    this.system.invalidate();
  }

  GetSpacing(): number {
    return this.style.spacing();
  }

  /** Follows `font`, taking whatever it has for every value this font object does not set itself. */
  SetFontObject(font: unknown): void {
    const usage = `Usage: ${this.label()}:SetFontObject(fontObject)`;
    const next = this.system.resolveOptionalFont(font, usage);
    for (let ancestor = next; ancestor !== null; ancestor = ancestor.style.object) {
      if (ancestor === this) throw new WidgetError(usage);
    }
    this.style.setObject(next);
    this.system.invalidate();
  }

  GetFontObject(): Font | null {
    return this.style.object;
  }

  /** Takes `font`'s values as its own and stops following any font object. */
  CopyFontObject(font: unknown): void {
    const usage = `Usage: ${this.label()}:CopyFontObject(fontObject)`;
    const source = this.system.resolveOptionalFont(font, usage);
    if (source === null) throw new WidgetError(usage);
    this.style.copy(source.style);
    this.system.invalidate();
  }
}
