import { AnchorPointSchema, FrameStrataSchema, type AnchorPoint, type FrameNode, type FrameStrata } from "@wow-storybook/contracts";
import { checkEnum, checkNumber, luaTruthy, optionalNumber, optionalString } from "./args.ts";
import { WidgetError } from "./errors.ts";
import {
  FontString,
  Line,
  MaskTexture,
  Region,
  SCRIPT_REGION_TYPES,
  Texture,
  TextureBase,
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
  protected mouseMotionEnabled = false;
  private usingParentLevel = false;
  private dontSavePosition = false;
  private flattensRenderLayers = false;
  private hyperlinksEnabled = false;
  private gamePadButtonEnabled = false;
  private gamePadStickEnabled = false;
  private clampInsets: readonly [left: number, right: number, top: number, bottom: number] = [0, 0, 0, 0];
  private mouseWheelEnabled = false;
  private keyboardEnabled = false;
  private movable = false;
  private clampedToScreen = false;
  private userPlaced = false;
  private resizable = false;
  private resizeBounds: readonly [minWidth: number, minHeight: number, maxWidth: number | null, maxHeight: number | null] = [0, 0, null, null];
  private propagateKeyboard = false;
  private readonly attributes = new Map<string, unknown>();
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
      if (!this.fixedLevel) this.applyLevel(next.level + this.levelStep());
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

  /** A template that names font objects, comma separated, gives the font string the last of them that exists; other templates are ignored. */
  CreateFontString(name?: unknown, drawLayer?: unknown, template?: unknown): FontString {
    const usage = `Usage: ${this.label()}:CreateFontString([name, drawLayer, templateName])`;
    const [layer, level] = checkDrawLayer(drawLayer, undefined, usage);
    const fontString = new FontString(this.system, optionalString(name, usage), this, layer, level);
    for (const fontName of (optionalString(template, usage) ?? "").split(",")) {
      const font = this.system.findFont(fontName.trim());
      if (font !== undefined) fontString.SetFontObject(font);
    }
    return fontString;
  }

  private applyStrata(strata: FrameStrata): void {
    this.strata = strata;
    for (const child of this.children) if (!child.fixedStrata) child.applyStrata(strata);
  }

  private levelStep(): number {
    return this.usingParentLevel ? 0 : 1;
  }

  private applyLevel(level: number): void {
    this.level = Math.min(MAX_FRAME_LEVEL, Math.max(0, level));
    for (const child of this.children) if (!child.fixedLevel) child.applyLevel(this.level + child.levelStep());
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

  /** With `true` the frame takes its parent's level instead of the level above it. */
  SetUsingParentLevel(using: unknown): void {
    this.usingParentLevel = luaTruthy(using);
    if (this.parentFrame !== null && !this.fixedLevel) this.applyLevel(this.parentFrame.level + this.levelStep());
  }

  IsUsingParentLevel(): boolean {
    return this.usingParentLevel;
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

  /** Whether this is the mouse-enabled frame the pointer is over. */
  IsMouseMotionFocus(): boolean {
    return this.system.input.hoveredFrame === this;
  }

  /** Turns mouse clicks and mouse motion on or off together. */
  EnableMouse(enable: unknown): void {
    this.mouseEnabled = luaTruthy(enable);
    this.mouseMotionEnabled = this.mouseEnabled;
  }

  /** True while either clicks or motion are enabled. */
  IsMouseEnabled(): boolean {
    return this.mouseEnabled || this.mouseMotionEnabled;
  }

  SetMouseClickEnabled(enable: unknown): void {
    this.mouseEnabled = luaTruthy(enable);
  }

  IsMouseClickEnabled(): boolean {
    return this.mouseEnabled;
  }

  SetMouseMotionEnabled(enable: unknown): void {
    this.mouseMotionEnabled = luaTruthy(enable);
  }

  IsMouseMotionEnabled(): boolean {
    return this.mouseMotionEnabled;
  }

  EnableGamePadButton(enable: unknown): void {
    this.gamePadButtonEnabled = luaTruthy(enable);
  }

  IsGamePadButtonEnabled(): boolean {
    return this.gamePadButtonEnabled;
  }

  EnableGamePadStick(enable: unknown): void {
    this.gamePadStickEnabled = luaTruthy(enable);
  }

  IsGamePadStickEnabled(): boolean {
    return this.gamePadStickEnabled;
  }

  SetDontSavePosition(dontSave: unknown): void {
    this.dontSavePosition = luaTruthy(dontSave);
  }

  GetDontSavePosition(): boolean {
    return this.dontSavePosition;
  }

  SetFlattensRenderLayers(flatten: unknown): void {
    this.flattensRenderLayers = luaTruthy(flatten);
  }

  GetFlattensRenderLayers(): boolean {
    return this.flattensRenderLayers;
  }

  SetHyperlinksEnabled(enabled: unknown): void {
    this.hyperlinksEnabled = luaTruthy(enabled);
  }

  GetHyperlinksEnabled(): boolean {
    return this.hyperlinksEnabled;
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

  SetClampRectInsets(left: unknown, right: unknown, top: unknown, bottom: unknown): void {
    const usage = `Usage: ${this.label()}:SetClampRectInsets(left, right, top, bottom)`;
    this.clampInsets = [checkNumber(left, usage), checkNumber(right, usage), checkNumber(top, usage), checkNumber(bottom, usage)];
  }

  GetClampRectInsets(): [left: number, right: number, top: number, bottom: number] {
    return [...this.clampInsets];
  }

  SetClampedToScreen(clamped: unknown): void {
    this.clampedToScreen = luaTruthy(clamped);
  }

  IsClampedToScreen(): boolean {
    return this.clampedToScreen;
  }

  SetUserPlaced(userPlaced: unknown): void {
    this.userPlaced = luaTruthy(userPlaced);
  }

  IsUserPlaced(): boolean {
    return this.userPlaced;
  }

  SetResizable(resizable: unknown): void {
    this.resizable = luaTruthy(resizable);
  }

  IsResizable(): boolean {
    return this.resizable;
  }

  /** The maximum width and height may be left out for no maximum. */
  SetResizeBounds(minWidth: unknown, minHeight: unknown, maxWidth?: unknown, maxHeight?: unknown): void {
    const usage = `Usage: ${this.label()}:SetResizeBounds(minWidth, minHeight [, maxWidth, maxHeight])`;
    const maximum = (value: unknown) => (value === undefined || value === null ? null : checkNumber(value, usage));
    this.resizeBounds = [optionalNumber(minWidth, 0, usage), optionalNumber(minHeight, 0, usage), maximum(maxWidth), maximum(maxHeight)];
  }

  GetResizeBounds(): [minWidth: number, minHeight: number, maxWidth: number | null, maxHeight: number | null] {
    return [...this.resizeBounds];
  }

  /** Sets the size, held between the resize bounds. */
  resizeTo(width: number, height: number): void {
    const [minWidth, minHeight, maxWidth, maxHeight] = this.resizeBounds;
    this.SetSize(Math.min(maxWidth ?? Infinity, Math.max(minWidth, width)), Math.min(maxHeight ?? Infinity, Math.max(minHeight, height)));
  }

  SetPropagateKeyboardInput(propagate: unknown): void {
    this.propagateKeyboard = luaTruthy(propagate);
  }

  GetPropagateKeyboardInput(): boolean {
    return this.propagateKeyboard;
  }

  /** Setting an attribute to a value it does not hold runs `OnAttributeChanged` with the name and the new value; nil removes it. */
  SetAttribute(name: unknown, value?: unknown): void {
    if (typeof name !== "string") throw new WidgetError(`Usage: ${this.label()}:SetAttribute("name", value)`);
    const previous = this.attributes.get(name);
    if (value === undefined || value === null) this.attributes.delete(name);
    else this.attributes.set(name, value);
    if (!Object.is(previous, value ?? undefined)) this.system.scripts.runScript(this, "OnAttributeChanged", [name, value ?? null]);
  }

  /** Sets an attribute without running `OnAttributeChanged`. */
  SetAttributeNoHandler(name: unknown, value?: unknown): void {
    if (typeof name !== "string") throw new WidgetError(`Usage: ${this.label()}:SetAttributeNoHandler("name", value)`);
    if (value === undefined || value === null) this.attributes.delete(name);
    else this.attributes.set(name, value);
  }

  ClearAttribute(name: unknown): void {
    if (typeof name !== "string") throw new WidgetError(`Usage: ${this.label()}:ClearAttribute("name")`);
    this.SetAttribute(name, null);
  }

  GetAttribute(name: unknown): unknown {
    if (typeof name !== "string") throw new WidgetError(`Usage: ${this.label()}:GetAttribute("name")`);
    return this.attributes.get(name) ?? null;
  }

  /** Follows the pointer until `StopMovingOrSizing`, when the frame is movable. */
  StartMoving(): void {
    this.system.input.startMoving(this);
  }

  /**
   * Resizes the frame from the corner or edge `point` (bottom right by
   * default) as the pointer moves, until `StopMovingOrSizing`, when the frame
   * is resizable. Only the size changes; the anchors stay as they are.
   */
  StartSizing(point?: unknown): void {
    const usage = `Usage: ${this.label()}:StartSizing(["point"])`;
    const corner: AnchorPoint = point === undefined || point === null ? "BOTTOMRIGHT" : checkEnum(point, AnchorPointSchema.options, usage);
    this.system.input.startSizing(this, corner);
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

  /** Sets the desaturation of every texture of this frame and its descendants; with `excludeRoot` this frame's own are left alone. */
  DesaturateHierarchy(desaturation: unknown, excludeRoot?: unknown): void {
    const value = checkNumber(desaturation, `Usage: ${this.label()}:DesaturateHierarchy(desaturation [, excludeRoot])`);
    const frames: Frame[] = luaTruthy(excludeRoot) ? [...this.children] : [this];
    for (const frame of frames) {
      frames.push(...frame.children);
      for (const region of frame.regions) if (region instanceof TextureBase) region.SetDesaturation(value);
    }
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
      mouseEnabled: this.IsMouseEnabled(),
    };
  }
}
