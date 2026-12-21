import type { Color, DrawLayer } from "@wow-storybook/contracts";
import { checkEnum, checkNumber, luaTruthy, optionalNumber, type ColorResult } from "./args.ts";
import { FRAME_TYPES, Frame } from "./frame.ts";
import { Texture, objectTypes, type ObjectTypes, type Region, type ScreenRect } from "./region.ts";
import type { FrameSystem } from "./system.ts";

const SLIDER_TYPES = objectTypes(FRAME_TYPES, "Slider");
const STATUS_BAR_TYPES = objectTypes(FRAME_TYPES, "StatusBar");
const ORIENTATIONS = ["HORIZONTAL", "VERTICAL"] as const;
const FILL_STYLES = ["STANDARD", "REVERSE", "CENTER"] as const;

type Orientation = (typeof ORIENTATIONS)[number];

/** A texture whose rectangle is decided by its frame, not by anchors: a slider's thumb or a status bar's bar. */
class PlacedTexture extends Texture {
  private readonly place: (width: number, height: number) => ScreenRect | null;

  constructor(system: FrameSystem, parent: Frame, layer: DrawLayer, place: (width: number, height: number) => ScreenRect | null) {
    super(system, null, parent, layer, 0);
    this.place = place;
  }

  protected override anchorTargets(): Region[] {
    return [this.parentFrame];
  }

  protected override solve(): ScreenRect | null {
    const scale = this.GetEffectiveScale();
    const width = this.intrinsicWidth() * scale;
    return this.place(width, this.intrinsicHeight(width) * scale);
  }
}

/** The value, range and orientation shared by sliders and status bars. */
export abstract class ValueFrame extends Frame {
  protected min = 0;
  protected max = 0;
  protected value = 0;
  protected orientation: Orientation = "VERTICAL";

  /** The value a requested one becomes inside the range. */
  protected snap(value: number): number {
    return Math.min(Math.max(value, this.min), this.max);
  }

  protected fraction(): number {
    return this.max > this.min ? (this.value - this.min) / (this.max - this.min) : 0;
  }

  protected applyValue(value: number): void {
    if (value === this.value) return;
    this.value = value;
    this.system.invalidate();
    this.system.scripts.runScript(this, "OnValueChanged", [value]);
  }

  SetMinMaxValues(min: unknown, max: unknown): void {
    const usage = `Usage: ${this.label()}:SetMinMaxValues(min, max)`;
    const [low, high] = [checkNumber(min, usage), checkNumber(max, usage)];
    const changed = low !== this.min || high !== this.max;
    this.min = low;
    this.max = high;
    this.system.invalidate();
    if (changed) this.system.scripts.runScript(this, "OnMinMaxChanged", [low, high]);
    this.applyValue(this.snap(this.value));
  }

  GetMinMaxValues(): [min: number, max: number] {
    return [this.min, this.max];
  }

  SetValue(value: unknown): void {
    this.applyValue(this.snap(checkNumber(value, `Usage: ${this.label()}:SetValue(value)`)));
  }

  GetValue(): number {
    return this.value;
  }

  SetOrientation(orientation: unknown): void {
    this.orientation = checkEnum(orientation, ORIENTATIONS, `Usage: ${this.label()}:SetOrientation("orientation")`);
    this.system.invalidate();
  }

  GetOrientation(): Orientation {
    return this.orientation;
  }
}

/**
 * A value between a minimum and a maximum with a thumb. A vertical slider has
 * its minimum at the top. `SetValue` moves to the nearest step; dragging
 * does so only after `SetObeyStepOnDrag(true)`.
 */
export class Slider extends ValueFrame {
  protected override mouseEnabled = true;
  protected override mouseMotionEnabled = true;
  private step = 0;
  private stepsPerPage = 0;
  private obeyStepOnDrag = false;
  private thumb: PlacedTexture | null = null;

  protected override objectTypes(): ObjectTypes {
    return SLIDER_TYPES;
  }

  protected override snap(value: number): number {
    const inRange = super.snap(value);
    return this.step > 0 ? super.snap(this.min + Math.round((inRange - this.min) / this.step) * this.step) : inRange;
  }

  SetValueStep(step: unknown): void {
    this.step = checkNumber(step, `Usage: ${this.label()}:SetValueStep(valueStep)`);
  }

  GetValueStep(): number {
    return this.step;
  }

  SetStepsPerPage(steps: unknown): void {
    this.stepsPerPage = checkNumber(steps, `Usage: ${this.label()}:SetStepsPerPage(steps)`);
  }

  GetStepsPerPage(): number {
    return this.stepsPerPage;
  }

  SetObeyStepOnDrag(obey: unknown): void {
    this.obeyStepOnDrag = luaTruthy(obey);
  }

  GetObeyStepOnDrag(): boolean {
    return this.obeyStepOnDrag;
  }

  private thumbRect(width: number, height: number): ScreenRect | null {
    const track = this.screenRect();
    if (track === null) return null;
    const fraction = this.fraction();
    if (this.orientation === "HORIZONTAL") {
      return { left: track.left + fraction * (track.width - width), bottom: track.bottom + (track.height - height) / 2, width, height };
    }
    return { left: track.left + (track.width - width) / 2, bottom: track.bottom + (1 - fraction) * (track.height - height), width, height };
  }

  SetThumbTexture(file: unknown): void {
    this.thumb ??= new PlacedTexture(this.system, this, "ARTWORK", (width, height) => this.thumbRect(width, height));
    this.thumb.SetTexture(file);
  }

  GetThumbTexture(): Texture | null {
    return this.thumb;
  }

  /** Moves the value to where the pointer, at `x`, `y` in screen units, holds the thumb. */
  dragTo(x: number, y: number): void {
    const track = this.screenRect();
    if (track === null) return;
    const thumb = this.thumb?.screenRect() ?? null;
    const horizontal = this.orientation === "HORIZONTAL";
    const size = horizontal ? (thumb?.width ?? 0) : (thumb?.height ?? 0);
    const span = (horizontal ? track.width : track.height) - size;
    const offset = horizontal ? x - track.left : track.bottom + track.height - y;
    const fraction = span > 0 ? Math.min(1, Math.max(0, (offset - size / 2) / span)) : 0;
    const raw = this.min + fraction * (this.max - this.min);
    this.applyValue(this.obeyStepOnDrag ? this.snap(raw) : raw);
  }
}

/** A bar filled to the fraction of its range the value reaches, from the left or bottom unless the fill style or reverse fill says otherwise. */
export class StatusBar extends ValueFrame {
  protected override max = 1;
  protected override orientation: Orientation = "HORIZONTAL";
  private fillStyle: (typeof FILL_STYLES)[number] = "STANDARD";
  private reverseFill = false;
  private bar: PlacedTexture | null = null;
  private color: Color = { r: 1, g: 1, b: 1, a: 1 };

  protected override objectTypes(): ObjectTypes {
    return STATUS_BAR_TYPES;
  }

  private barRect(): ScreenRect | null {
    const frame = this.screenRect();
    if (frame === null) return null;
    const horizontal = this.orientation === "HORIZONTAL";
    const extent = horizontal ? frame.width : frame.height;
    const length = extent * this.fraction();
    let offset = 0;
    if (this.fillStyle === "CENTER") offset = (extent - length) / 2;
    else if (this.fillStyle === "REVERSE" || this.reverseFill) offset = extent - length;
    return horizontal
      ? { left: frame.left + offset, bottom: frame.bottom, width: length, height: frame.height }
      : { left: frame.left, bottom: frame.bottom + offset, width: frame.width, height: length };
  }

  SetStatusBarTexture(file: unknown): void {
    if (this.bar === null) {
      this.bar = new PlacedTexture(this.system, this, "BORDER", () => this.barRect());
      this.bar.SetVertexColor(this.color.r, this.color.g, this.color.b, this.color.a);
    }
    this.bar.SetTexture(file);
  }

  GetStatusBarTexture(): Texture | null {
    return this.bar;
  }

  SetStatusBarColor(...args: unknown[]): void {
    const usage = `Usage: ${this.label()}:SetStatusBarColor(r, g, b [, a])`;
    this.color = { r: checkNumber(args[0], usage), g: checkNumber(args[1], usage), b: checkNumber(args[2], usage), a: optionalNumber(args[3], 1, usage) };
    this.bar?.SetVertexColor(this.color.r, this.color.g, this.color.b, this.color.a);
  }

  GetStatusBarColor(): ColorResult {
    return [this.color.r, this.color.g, this.color.b, this.color.a];
  }

  SetFillStyle(style: unknown): void {
    this.fillStyle = checkEnum(style, FILL_STYLES, `Usage: ${this.label()}:SetFillStyle("style")`);
    this.system.invalidate();
  }

  GetFillStyle(): string {
    return this.fillStyle;
  }

  /** A reversed bar fills from the right, or from the top when vertical. */
  SetReverseFill(reverse: unknown): void {
    this.reverseFill = luaTruthy(reverse);
    this.system.invalidate();
  }

  GetReverseFill(): boolean {
    return this.reverseFill;
  }
}
