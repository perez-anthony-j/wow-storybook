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
} from "./region.ts";
import type { FrameSystem } from "./system.ts";

const FRAME_TYPES = objectTypes(SCRIPT_REGION_TYPES, "Frame");
const BUTTON_TYPES = objectTypes(FRAME_TYPES, "Button");
const CHECK_BUTTON_TYPES = objectTypes(BUTTON_TYPES, "CheckButton");
const EDIT_BOX_TYPES = objectTypes(FRAME_TYPES, "EditBox");
const SCROLL_FRAME_TYPES = objectTypes(FRAME_TYPES, "ScrollFrame");
const SLIDER_TYPES = objectTypes(FRAME_TYPES, "Slider");
const STATUS_BAR_TYPES = objectTypes(FRAME_TYPES, "StatusBar");

const MAX_FRAME_LEVEL = 10000;

/**
 * A frame. Without an explicit strata or level it follows its parent: the
 * parent's strata and the parent's level plus one.
 */
export class Frame extends Region {
  private readonly children: Frame[] = [];
  private readonly regions: LayeredRegion[] = [];
  private explicitStrata: FrameStrata | null = null;
  private explicitLevel: number | null = null;
  private toplevel = false;
  private clipsChildren = false;
  protected mouseEnabled = false;

  constructor(system: FrameSystem, name: string | null, parent: Frame | null) {
    super(system, name, parent);
    (parent?.children ?? system.rootFrames).push(this);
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

  SetFrameStrata(strata: unknown): void {
    this.explicitStrata = checkEnum(strata, FrameStrataSchema.options, `Usage: ${this.label()}:SetFrameStrata(strata)`);
  }

  GetFrameStrata(): FrameStrata {
    return this.explicitStrata ?? this.parentFrame?.GetFrameStrata() ?? "MEDIUM";
  }

  SetFrameLevel(level: unknown): void {
    const value = Math.trunc(checkNumber(level, `Usage: ${this.label()}:SetFrameLevel(level)`));
    this.explicitLevel = Math.min(MAX_FRAME_LEVEL, Math.max(0, value));
  }

  GetFrameLevel(): number {
    return this.explicitLevel ?? (this.parentFrame === null ? 0 : this.parentFrame.GetFrameLevel() + 1);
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
    if (top >= this.GetFrameLevel()) this.explicitLevel = Math.min(MAX_FRAME_LEVEL, top + 1);
  }

  /** Moves this frame below every other frame in its strata, stopping at level 0. */
  Lower(): void {
    const bottom = Math.min(...this.strataPeerLevels());
    if (bottom <= this.GetFrameLevel()) this.explicitLevel = Math.max(0, bottom - 1);
  }

  EnableMouse(enable: unknown): void {
    this.mouseEnabled = luaTruthy(enable);
  }

  IsMouseEnabled(): boolean {
    return this.mouseEnabled;
  }

  SetClipsChildren(clips: unknown): void {
    this.clipsChildren = luaTruthy(clips);
  }

  DoesClipChildren(): boolean {
    return this.clipsChildren;
  }

  override snapshotNode(): FrameNode {
    return {
      ...super.snapshotNode(),
      strata: this.GetFrameStrata(),
      level: this.GetFrameLevel(),
      clipsChildren: this.clipsChildren,
      mouseEnabled: this.mouseEnabled,
    };
  }
}

export class Button extends Frame {
  protected override mouseEnabled = true;

  protected override objectTypes(): ObjectTypes {
    return BUTTON_TYPES;
  }
}

export class CheckButton extends Button {
  protected override objectTypes(): ObjectTypes {
    return CHECK_BUTTON_TYPES;
  }
}

export class EditBox extends Frame {
  protected override mouseEnabled = true;

  protected override objectTypes(): ObjectTypes {
    return EDIT_BOX_TYPES;
  }
}

export class ScrollFrame extends Frame {
  protected override objectTypes(): ObjectTypes {
    return SCROLL_FRAME_TYPES;
  }
}

export class Slider extends Frame {
  protected override objectTypes(): ObjectTypes {
    return SLIDER_TYPES;
  }
}

export class StatusBar extends Frame {
  protected override objectTypes(): ObjectTypes {
    return STATUS_BAR_TYPES;
  }
}
