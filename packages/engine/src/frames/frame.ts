import { FrameStrataSchema, type FrameNode, type FrameStrata } from "@wow-storybook/contracts";
import { checkEnum, checkNumber, luaTruthy, optionalString } from "./args.ts";
import { WidgetError } from "./errors.ts";
import {
  FontString,
  Line,
  MaskTexture,
  Region,
  SCRIPT_REGION_TYPES,
  Texture,
  checkDrawLayer,
  objectTypes,
  type LayeredRegion,
  type ObjectTypes,
  type ScreenRect,
} from "./region.ts";
import type { ScrollFrame } from "./scroll.ts";
import type { FrameSystem } from "./system.ts";

export const FRAME_TYPES = objectTypes(SCRIPT_REGION_TYPES, "Frame");

const MAX_FRAME_LEVEL = 10000;

/**
 * A frame. It starts with its parent's strata and the parent's level plus
 * one. Setting a frame's strata or level, or giving it a new parent, carries
 * the strata, and the level plus one, down to each child that has not fixed
 * its own with `SetFixedFrameStrata` or `SetFixedFrameLevel`.
 */
export class Frame extends Region {
  private readonly children: Frame[] = [];
  private readonly regions: LayeredRegion[] = [];
  private strata: FrameStrata;
  private level: number;
  private fixedStrata = false;
  private fixedLevel = false;
  private toplevel = false;
  private frameId = 0;
  protected clipsChildren = false;
  protected mouseEnabled = false;
  private mouseWheelEnabled = false;
  private keyboardEnabled = false;
  private movable = false;
  private clampedToScreen = false;
  private hitInsets: readonly [left: number, right: number, top: number, bottom: number] = [0, 0, 0, 0];
  private dragButtons: ReadonlySet<string> = new Set();
  private scrollOwner: ScrollFrame | null = null;

  constructor(system: FrameSystem, name: string | null, parent: Frame | null) {
    super(system, name, parent);
    (parent?.children ?? system.rootFrames).push(this);
    this.strata = parent?.strata ?? "MEDIUM";
    this.level = parent === null ? 0 : Math.min(MAX_FRAME_LEVEL, parent.level + 1);
  }

  protected objectTypes(): ObjectTypes {
    return FRAME_TYPES;
  }

  override asFrame(): Frame {
    return this;
  }

  SetParent(parent: unknown): void {
    const next = this.system.resolveOptionalFrame(parent, `Usage: ${this.label()}:SetParent(parent)`);
    for (let ancestor = next; ancestor !== null; ancestor = ancestor.GetParent()) {
      if (ancestor === this) {
        throw new WidgetError(`Action[SetParent] failed because[Can't create a parent loop]: attempted from: ${this.label()}:SetParent.`);
      }
    }
    const siblings = this.parentFrame?.children ?? this.system.rootFrames;
    siblings.splice(siblings.indexOf(this), 1);
    (next?.children ?? this.system.rootFrames).push(this);
    this.parentFrame = next;
    if (next !== null) {
      if (!this.fixedStrata) this.applyStrata(next.strata);
      if (!this.fixedLevel) this.applyLevel(next.level + 1);
    }
    this.system.invalidate();
  }

  GetChildren(): Frame[] {
    return [...this.children];
  }

  GetNumChildren(): number {
    return this.children.length;
  }

  GetRegions(): LayeredRegion[] {
    return [...this.regions];
  }

  GetNumRegions(): number {
    return this.regions.length;
  }

  /** Called by a region when it is created in or moved to this frame. */
  attachRegion(region: LayeredRegion): void {
    this.regions.push(region);
  }

  /** Called by a region when it moves to another frame. */
  detachRegion(region: LayeredRegion): void {
    this.regions.splice(this.regions.indexOf(region), 1);
  }

  CreateTexture(name?: unknown, drawLayer?: unknown, subLevel?: unknown): Texture {
    const usage = `Usage: ${this.label()}:CreateTexture([name, drawLayer, templateName, subLevel])`;
    const [layer, level] = checkDrawLayer(drawLayer, subLevel, usage);
    return new Texture(this.system, optionalString(name, usage), this, layer, level);
  }

  CreateMaskTexture(name?: unknown, drawLayer?: unknown, subLevel?: unknown): MaskTexture {
    const usage = `Usage: ${this.label()}:CreateMaskTexture([name, drawLayer, templateName, subLevel])`;
    const [layer, level] = checkDrawLayer(drawLayer, subLevel, usage);
    return new MaskTexture(this.system, optionalString(name, usage), this, layer, level);
  }

  CreateLine(name?: unknown, drawLayer?: unknown, subLevel?: unknown): Line {
    const usage = `Usage: ${this.label()}:CreateLine([name, drawLayer, templateName, subLevel])`;
    const [layer, level] = checkDrawLayer(drawLayer, subLevel, usage);
    return new Line(this.system, optionalString(name, usage), this, layer, level);
  }

  CreateFontString(name?: unknown, drawLayer?: unknown): FontString {
    const usage = `Usage: ${this.label()}:CreateFontString([name, drawLayer, templateName])`;
    const [layer, level] = checkDrawLayer(drawLayer, undefined, usage);
    return new FontString(this.system, optionalString(name, usage), this, layer, level);
  }

  private applyStrata(strata: FrameStrata): void {
    this.strata = strata;
    for (const child of this.children) if (!child.fixedStrata) child.applyStrata(strata);
  }

  private applyLevel(level: number): void {
    this.level = Math.min(MAX_FRAME_LEVEL, Math.max(0, level));
    for (const child of this.children) if (!child.fixedLevel) child.applyLevel(this.level + 1);
  }

  SetFrameStrata(strata: unknown): void {
    this.applyStrata(checkEnum(strata, FrameStrataSchema.options, `Usage: ${this.label()}:SetFrameStrata(strata)`));
  }

  GetFrameStrata(): FrameStrata {
    return this.strata;
  }

  SetFrameLevel(level: unknown): void {
    this.applyLevel(Math.trunc(checkNumber(level, `Usage: ${this.label()}:SetFrameLevel(level)`)));
  }

  GetFrameLevel(): number {
    return this.level;
  }

  /** A fixed strata is not changed by the parent's strata or by `SetParent`. */
  SetFixedFrameStrata(fixed: unknown): void {
    this.fixedStrata = luaTruthy(fixed);
  }

  IsFixedFrameStrata(): boolean {
    return this.fixedStrata;
  }

  /** A fixed level is not changed by the parent's level or by `SetParent`. */
  SetFixedFrameLevel(fixed: unknown): void {
    this.fixedLevel = luaTruthy(fixed);
  }

  IsFixedFrameLevel(): boolean {
    return this.fixedLevel;
  }

  SetID(id: unknown): void {
    this.frameId = Math.trunc(checkNumber(id, `Usage: ${this.label()}:SetID(ID)`));
  }

  GetID(): number {
    return this.frameId;
  }

  SetToplevel(toplevel: unknown): void {
    this.toplevel = luaTruthy(toplevel);
  }

  IsToplevel(): boolean {
    return this.toplevel;
  }

  private strataPeerLevels(): number[] {
    const strata = this.GetFrameStrata();
    return this.system
      .allFrames()
      .filter((frame) => frame !== this && frame.GetFrameStrata() === strata)
      .map((frame) => frame.GetFrameLevel());
  }

  /** Moves this frame above every other frame in its strata. */
  Raise(): void {
    const top = Math.max(...this.strataPeerLevels());
    if (top >= this.level) this.applyLevel(top + 1);
  }

  /** Moves this frame below every other frame in its strata, stopping at level 0. */
  Lower(): void {
    const bottom = Math.min(...this.strataPeerLevels());
    if (bottom <= this.level) this.applyLevel(bottom - 1);
  }

  EnableMouse(enable: unknown): void {
    this.mouseEnabled = luaTruthy(enable);
  }

  IsMouseEnabled(): boolean {
    return this.mouseEnabled;
  }

  EnableMouseWheel(enable: unknown): void {
    this.mouseWheelEnabled = luaTruthy(enable);
  }

  IsMouseWheelEnabled(): boolean {
    return this.mouseWheelEnabled;
  }

  EnableKeyboard(enable: unknown): void {
    this.keyboardEnabled = luaTruthy(enable);
  }

  IsKeyboardEnabled(): boolean {
    return this.keyboardEnabled;
  }

  /** Positive insets shrink the area that receives the mouse. */
  SetHitRectInsets(left: unknown, right: unknown, top: unknown, bottom: unknown): void {
    const usage = `Usage: ${this.label()}:SetHitRectInsets(left, right, top, bottom)`;
    this.hitInsets = [checkNumber(left, usage), checkNumber(right, usage), checkNumber(top, usage), checkNumber(bottom, usage)];
  }

  GetHitRectInsets(): [left: number, right: number, top: number, bottom: number] {
    return [...this.hitInsets];
  }

  /** The area that receives the mouse, in screen units, or null when the frame has no rectangle. */
  hitRect(): ScreenRect | null {
    const rect = this.screenRect();
    if (rect === null) return null;
    const scale = this.GetEffectiveScale();
    const [left, right, top, bottom] = this.hitInsets;
    return {
      left: rect.left + left * scale,
      bottom: rect.bottom + bottom * scale,
      width: rect.width - (left + right) * scale,
      height: rect.height - (top + bottom) * scale,
    };
  }

  /** `RegisterForDrag("LeftButton", ...)`; no arguments stops the frame being dragged. */
  RegisterForDrag(...buttons: unknown[]): void {
    const usage = `Usage: ${this.label()}:RegisterForDrag(["button1" [, "button2"...]])`;
    this.dragButtons = new Set(
      buttons.map((button) => {
        if (typeof button !== "string") throw new WidgetError(usage);
        return button.toLowerCase();
      }),
    );
  }

  registersDrag(button: string): boolean {
    return this.dragButtons.has(button.toLowerCase());
  }

  SetMovable(movable: unknown): void {
    this.movable = luaTruthy(movable);
  }

  IsMovable(): boolean {
    return this.movable;
  }

  SetClampedToScreen(clamped: unknown): void {
    this.clampedToScreen = luaTruthy(clamped);
  }

  IsClampedToScreen(): boolean {
    return this.clampedToScreen;
  }

  /** Follows the pointer until `StopMovingOrSizing`, when the frame is movable. */
  StartMoving(): void {
    this.system.input.startMoving(this);
  }

  StopMovingOrSizing(): void {
    this.system.input.stopMoving();
  }

  /** Re-anchors the frame so its bottom-left corner is at `left`, `bottom` in screen units. */
  placeAt(left: number, bottom: number): void {
    const scale = this.GetEffectiveScale();
    this.ClearAllPoints();
    this.SetPoint("BOTTOMLEFT", this.system.UIParent, "BOTTOMLEFT", left / scale, bottom / scale);
  }

  SetClipsChildren(clips: unknown): void {
    this.clipsChildren = luaTruthy(clips);
  }

  DoesClipChildren(): boolean {
    return this.clipsChildren;
  }

  /** Called by a ScrollFrame when this frame becomes or stops being its scroll child. */
  setScrollOwner(owner: ScrollFrame | null): void {
    if (owner !== null) this.checkAnchorTarget("SetScrollChild", owner);
    this.scrollOwner = owner;
  }

  protected override anchorTargets(): Region[] {
    const targets = super.anchorTargets();
    return this.scrollOwner === null ? targets : [...targets, this.scrollOwner];
  }

  protected override solve(): ScreenRect | null {
    if (this.scrollOwner === null) return super.solve();
    const scale = this.GetEffectiveScale();
    const origin = this.scrollOwner.scrollChildOrigin(scale);
    if (origin === null) return null;
    const [left, top] = origin;
    const width = this.intrinsicWidth() * scale;
    const height = this.intrinsicHeight(this.intrinsicWidth()) * scale;
    return { left, bottom: top - height, width, height };
  }

  override snapshotNode(): FrameNode {
    return {
      ...super.snapshotNode(),
      strata: this.strata,
      level: this.level,
      clipsChildren: this.clipsChildren,
      mouseEnabled: this.mouseEnabled,
    };
  }
}
