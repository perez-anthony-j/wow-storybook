import {
  AnchorPointSchema,
  DrawLayerSchema,
  type AnchorPoint,
  type Color,
  type DrawLayer,
  type FrameNode,
  type NodeOwner,
} from "@wow-storybook/contracts";
import { checkColor, checkEnum, checkNumber, colorResult, luaTruthy, optionalNumber, optionalString, type ColorResult } from "./args.ts";
import { AnimationGroup } from "./animation.ts";
import { WidgetError } from "./errors.ts";
import { FontProperties } from "./font.ts";
import type { Font } from "./fontobject.ts";
import type { Frame } from "./frame.ts";
import type { FrameSystem, TextureSize } from "./system.ts";
import { layoutText, type FontSpec, type TextLayout } from "./text.ts";

/** One stored `SetPoint`. `relativeTo` null means the screen. */
export interface Anchor {
  readonly point: AnchorPoint;
  readonly relativeTo: Region | null;
  readonly relativePoint: AnchorPoint;
  readonly x: number;
  readonly y: number;
}

/** A rectangle in screen UI units, origin bottom-left. */
export interface ScreenRect {
  readonly left: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}

export type PointResult = [point: AnchorPoint, relativeTo: Region | null, relativePoint: AnchorPoint, x: number, y: number];
export type RectResult = [left: number, bottom: number, width: number, height: number];

/** `type` is `GetObjectType()`; `chain` is every name `IsObjectType` accepts. */
export interface ObjectTypes {
  readonly type: string;
  readonly chain: readonly string[];
}

export function objectTypes(parent: ObjectTypes | null, type: string): ObjectTypes {
  return { type, chain: [...(parent?.chain ?? []), type] };
}

export const SCRIPT_REGION_TYPES = objectTypes(objectTypes(objectTypes(null, "Object"), "ScriptObject"), "ScriptRegion");
const LAYERED_REGION_TYPES = objectTypes(objectTypes(SCRIPT_REGION_TYPES, "Region"), "LayeredRegion");
const TEXTURE_BASE_TYPES = objectTypes(LAYERED_REGION_TYPES, "TextureBase");
const TEXTURE_TYPES = objectTypes(TEXTURE_BASE_TYPES, "Texture");
const MASK_TEXTURE_TYPES = objectTypes(TEXTURE_BASE_TYPES, "MaskTexture");
const LINE_TYPES = objectTypes(TEXTURE_BASE_TYPES, "Line");
const FONT_STRING_TYPES = objectTypes(objectTypes(LAYERED_REGION_TYPES, "FontInstance"), "FontString");

const POINT_FACTORS: Record<AnchorPoint, readonly [number, number]> = {
  TOPLEFT: [0, 1],
  TOP: [0.5, 1],
  TOPRIGHT: [1, 1],
  LEFT: [0, 0.5],
  CENTER: [0.5, 0.5],
  RIGHT: [1, 0.5],
  BOTTOMLEFT: [0, 0],
  BOTTOM: [0.5, 0],
  BOTTOMRIGHT: [1, 0],
};

const WHITE: Color = { r: 1, g: 1, b: 1, a: 1 };

interface AxisEntry {
  readonly factor: number;
  readonly position: number;
}

interface Span {
  readonly start: number;
  readonly size: number;
}

/**
 * Picks which of two anchors pinning the same edge of an axis decides it.
 * The anchor set first is kept; this has not been checked against the client.
 */
function sharedEdgeWinner(earlier: AxisEntry, _later: AxisEntry): AxisEntry {
  return earlier;
}

function edgeEntry(entries: readonly AxisEntry[], first: AxisEntry, beyond: (factor: number, kept: number) => boolean): AxisEntry {
  return entries.reduce((kept, entry) => {
    if (entry.factor === kept.factor) return sharedEdgeWinner(kept, entry);
    return beyond(entry.factor, kept.factor) ? entry : kept;
  }, first);
}

function solveAxis(lo: AxisEntry, hi: AxisEntry, intrinsic: () => number): Span {
  const size = lo.factor === hi.factor ? intrinsic() : (hi.position - lo.position) / (hi.factor - lo.factor);
  return { start: lo.position - lo.factor * size, size };
}

function pointPosition(rect: ScreenRect, point: AnchorPoint): [number, number] {
  const [fx, fy] = POINT_FACTORS[point];
  return [rect.left + fx * rect.width, rect.bottom + fy * rect.height];
}

export function checkDrawLayer(layer: unknown, subLevel: unknown, usage: string): [DrawLayer, number] {
  const drawLayer = layer === undefined || layer === null ? "ARTWORK" : checkEnum(layer, DrawLayerSchema.options, usage);
  const level = Math.trunc(optionalNumber(subLevel, 0, usage));
  if (level < -8 || level > 7) throw new WidgetError(usage);
  return [drawLayer, level];
}

/**
 * Anything with a rectangle: frames and the regions they own. Method names
 * match the client's widget API so the Lua binding maps each call onto one
 * method. Arguments that arrive from Lua are typed `unknown` and validated
 * the way the client does, throwing `WidgetError`.
 */
export abstract class Region {
  readonly id: number;
  protected readonly system: FrameSystem;
  protected parentFrame: Frame | null;
  private readonly name: string | null;
  protected anchors: Anchor[] = [];
  protected explicitWidth = 0;
  protected explicitHeight = 0;
  private scale = 1;
  private shown = true;
  private alpha = 1;
  private ignoreParentScale = false;
  private ignoreParentAlpha = false;
  private forbidden = false;
  private nudge: readonly [x: number, y: number] = [0, 0];
  private readonly animationGroups: AnimationGroup[] = [];
  private cacheVersion = -1;
  private cachedRect: ScreenRect | null = null;
  /** Whose code created this object; see the `owner` of {@link FrameNode}. */
  readonly createdBy: NodeOwner;
  private shownBy: NodeOwner | null = null;

  constructor(system: FrameSystem, name: string | null, parent: Frame | null) {
    this.system = system;
    this.parentFrame = parent;
    this.name = name;
    const running = system.owners.running();
    this.createdBy = running.kind === "client" && parent !== null ? parent.createdBy : running;
    this.id = system.register(this, name);
  }

  protected abstract objectTypes(): ObjectTypes;

  /** This region as a Frame, or null when it is not one. */
  asFrame(): Frame | null {
    return null;
  }

  protected label(): string {
    return this.name ?? "<unnamed>";
  }

  GetName(): string | null {
    return this.name;
  }

  GetObjectType(): string {
    return this.objectTypes().type;
  }

  IsObjectType(type: unknown): boolean {
    if (typeof type !== "string") return false;
    const wanted = type.toLowerCase();
    return this.objectTypes().chain.some((candidate) => candidate.toLowerCase() === wanted);
  }

  GetParent(): Frame | null {
    return this.parentFrame;
  }

  IsForbidden(): boolean {
    return this.forbidden;
  }

  SetForbidden(): void {
    this.forbidden = true;
  }

  /** Templates are not applied. */
  CreateAnimationGroup(name?: unknown): AnimationGroup {
    const group = new AnimationGroup(this, optionalString(name, `Usage: ${this.label()}:CreateAnimationGroup([name, inherits])`));
    this.animationGroups.push(group);
    return group;
  }

  GetAnimationGroups(): AnimationGroup[] {
    return [...this.animationGroups];
  }

  StopAnimating(): void {
    for (const group of this.animationGroups) group.Stop();
  }

  /** Always `false, false`: nothing in a preview is protected. */
  IsProtected(): [isProtected: boolean, explicitlyProtected: boolean] {
    return [false, false];
  }

  private checkPoint(value: unknown, method: string): AnchorPoint {
    return checkEnum(value, AnchorPointSchema.options, `${this.label()}:${method}(): Invalid region point ${String(value)}`);
  }

  protected resolveRelative(value: unknown, method: string): Region | null {
    if (value === undefined || value === null) return this.parentFrame;
    if (value instanceof Region) return value;
    if (typeof value === "string") {
      const found = this.system.findByName(value);
      if (found === undefined) throw new WidgetError(`${this.label()}:${method}(): Couldn't find region named '${value}'`);
      return found;
    }
    throw new WidgetError(`${this.label()}:${method}(): Wrong object type for relativeTo`);
  }

  protected anchorTargets(): Region[] {
    return this.anchors.flatMap((anchor) => (anchor.relativeTo === null ? [] : [anchor.relativeTo]));
  }

  private dependsOn(region: Region): boolean {
    const seen = new Set<Region>([this]);
    const pending: Region[] = [this];
    for (let current = pending.pop(); current !== undefined; current = pending.pop()) {
      for (const target of current.anchorTargets()) {
        if (target === region) return true;
        if (!seen.has(target)) {
          seen.add(target);
          pending.push(target);
        }
      }
    }
    return false;
  }

  protected checkAnchorTarget(method: string, target: Region | null): void {
    const fail = (reason: string) =>
      new WidgetError(`Action[${method}] failed because[${reason}]: attempted from: ${this.label()}:${method}.`);
    if (target === this) throw fail("Cannot anchor to itself");
    if (target !== null && target.dependsOn(this)) throw fail("Cannot anchor to a region dependent on it");
  }

  /**
   * Accepts `(point)`, `(point, x, y)`, `(point, relativeTo)`,
   * `(point, relativeTo, x, y)`, `(point, relativeTo, relativePoint)` and
   * `(point, relativeTo, relativePoint, x, y)`. `relativeTo` may be a region,
   * a global name, or nil for the parent.
   */
  SetPoint(...args: unknown[]): void {
    const point = this.checkPoint(args[0], "SetPoint");
    let relativeTo: Region | null = this.parentFrame;
    let relativePoint = point;
    let rest = args.slice(1);
    if (rest.length > 0 && typeof rest[0] !== "number") {
      relativeTo = this.resolveRelative(rest[0], "SetPoint");
      rest = rest.slice(1);
      if (rest.length > 0 && typeof rest[0] !== "number") {
        if (rest[0] !== undefined && rest[0] !== null) relativePoint = this.checkPoint(rest[0], "SetPoint");
        rest = rest.slice(1);
      }
    }
    const usage = `Usage: ${this.label()}:SetPoint(point [, relativeTo [, relativePoint]] [, offsetX, offsetY])`;
    const anchor: Anchor = {
      point,
      relativeTo,
      relativePoint,
      x: optionalNumber(rest[0], 0, usage),
      y: optionalNumber(rest[1], 0, usage),
    };
    this.checkAnchorTarget("SetPoint", relativeTo);
    const index = this.anchors.findIndex((existing) => existing.point === point);
    if (index === -1) this.anchors.push(anchor);
    else this.anchors[index] = anchor;
    this.system.invalidate();
  }

  SetAllPoints(relativeTo?: unknown): void {
    const target = this.resolveRelative(relativeTo, "SetAllPoints");
    this.checkAnchorTarget("SetAllPoints", target);
    this.anchors = [
      { point: "TOPLEFT", relativeTo: target, relativePoint: "TOPLEFT", x: 0, y: 0 },
      { point: "BOTTOMRIGHT", relativeTo: target, relativePoint: "BOTTOMRIGHT", x: 0, y: 0 },
    ];
    this.system.invalidate();
  }

  ClearAllPoints(): void {
    this.anchors = [];
    this.system.invalidate();
  }

  ClearPoint(point: unknown): void {
    const name = this.checkPoint(point, "ClearPoint");
    this.anchors = this.anchors.filter((anchor) => anchor.point !== name);
    this.system.invalidate();
  }

  GetNumPoints(): number {
    return this.anchors.length;
  }

  GetPointByName(point: unknown): PointResult | null {
    const name = this.checkPoint(point, "GetPointByName");
    const index = this.anchors.findIndex((anchor) => anchor.point === name);
    return index === -1 ? null : this.GetPoint(index + 1);
  }

  private moveAnchors(move: (anchor: Anchor) => readonly [x: number, y: number]): void {
    this.anchors = this.anchors.map((anchor) => {
      const [x, y] = move(anchor);
      return { ...anchor, x, y };
    });
    this.system.invalidate();
  }

  /** Adds `x`, `y` to the offset of every point. */
  AdjustPointsOffset(x: unknown, y: unknown): void {
    const usage = `Usage: ${this.label()}:AdjustPointsOffset(x, y)`;
    const [dx, dy] = [checkNumber(x, usage), checkNumber(y, usage)];
    this.moveAnchors((anchor) => [anchor.x + dx, anchor.y + dy]);
  }

  /** Gives every point the offset `x`, `y`. */
  SetPointsOffset(x: unknown, y: unknown): void {
    const usage = `Usage: ${this.label()}:SetPointsOffset(x, y)`;
    const offset = [checkNumber(x, usage), checkNumber(y, usage)] as const;
    this.moveAnchors(() => offset);
  }

  ClearPointsOffset(): void {
    this.moveAnchors(() => [0, 0]);
  }

  /** 1-based, in the order the points were first set. */
  GetPoint(index = 1): PointResult | null {
    const anchor = this.anchors[index - 1];
    if (anchor === undefined) return null;
    return [anchor.point, anchor.relativeTo, anchor.relativePoint, anchor.x, anchor.y];
  }

  SetWidth(width: unknown): void {
    this.explicitWidth = checkNumber(width, `Usage: ${this.label()}:SetWidth(width)`);
    this.system.invalidate();
  }

  SetHeight(height: unknown): void {
    this.explicitHeight = checkNumber(height, `Usage: ${this.label()}:SetHeight(height)`);
    this.system.invalidate();
  }

  SetSize(width: unknown, height: unknown): void {
    const usage = `Usage: ${this.label()}:SetSize(width, height)`;
    const w = checkNumber(width, usage);
    const h = checkNumber(height, usage);
    this.explicitWidth = w;
    this.explicitHeight = h;
    this.system.invalidate();
  }

  protected intrinsicWidth(): number {
    return this.explicitWidth;
  }

  protected intrinsicHeight(_width: number): number {
    return this.explicitHeight;
  }

  GetWidth(): number {
    const rect = this.screenRect();
    return rect === null ? this.intrinsicWidth() : rect.width / this.GetEffectiveScale();
  }

  GetHeight(): number {
    const rect = this.screenRect();
    return rect === null ? this.intrinsicHeight(this.intrinsicWidth()) : rect.height / this.GetEffectiveScale();
  }

  GetSize(): [width: number, height: number] {
    return [this.GetWidth(), this.GetHeight()];
  }

  GetRect(): RectResult | null {
    const rect = this.screenRect();
    if (rect === null) return null;
    const scale = this.GetEffectiveScale();
    return [rect.left / scale, rect.bottom / scale, rect.width / scale, rect.height / scale];
  }

  GetLeft(): number | null {
    const rect = this.GetRect();
    return rect === null ? null : rect[0];
  }

  GetBottom(): number | null {
    const rect = this.GetRect();
    return rect === null ? null : rect[1];
  }

  GetRight(): number | null {
    const rect = this.GetRect();
    return rect === null ? null : rect[0] + rect[2];
  }

  GetTop(): number | null {
    const rect = this.GetRect();
    return rect === null ? null : rect[1] + rect[3];
  }

  GetCenter(): [x: number, y: number] | null {
    const rect = this.GetRect();
    return rect === null ? null : [rect[0] + rect[2] / 2, rect[1] + rect[3] / 2];
  }

  SetScale(scale: unknown): void {
    const value = checkNumber(scale, `Usage: ${this.label()}:SetScale(scale)`);
    if (value <= 0) throw new WidgetError(`${this.label()}:SetScale(): Scale must be > 0`);
    this.scale = value;
    this.system.invalidate();
  }

  GetScale(): number {
    return this.scale;
  }

  GetEffectiveScale(): number {
    return this.scale * (this.ignoreParentScale ? 1 : (this.parentFrame?.GetEffectiveScale() ?? 1));
  }

  SetIgnoreParentScale(ignore: unknown): void {
    this.ignoreParentScale = luaTruthy(ignore);
    this.system.invalidate();
  }

  IsIgnoringParentScale(): boolean {
    return this.ignoreParentScale;
  }

  Show(): void {
    this.setShownFlag(true);
  }

  Hide(): void {
    this.shown = false;
  }

  SetShown(shown: unknown): void {
    this.setShownFlag(luaTruthy(shown));
  }

  private setShownFlag(shown: boolean): void {
    if (shown && !this.shown && (this.createdBy.kind === "client" || this.createdBy.kind === "fake")) {
      const running = this.system.owners.running();
      this.shownBy = running.kind === "client" ? null : running;
    }
    this.shown = shown;
  }

  IsShown(): boolean {
    return this.shown;
  }

  IsVisible(): boolean {
    return this.shown && (this.parentFrame?.IsVisible() ?? true);
  }

  SetAlpha(alpha: unknown): void {
    const value = checkNumber(alpha, `Usage: ${this.label()}:SetAlpha(alpha)`);
    this.alpha = Math.min(1, Math.max(0, value));
  }

  GetAlpha(): number {
    return this.alpha;
  }

  GetEffectiveAlpha(): number {
    return this.alpha * (this.ignoreParentAlpha ? 1 : (this.parentFrame?.GetEffectiveAlpha() ?? 1));
  }

  SetIgnoreParentAlpha(ignore: unknown): void {
    this.ignoreParentAlpha = luaTruthy(ignore);
  }

  IsIgnoringParentAlpha(): boolean {
    return this.ignoreParentAlpha;
  }

  IsRectValid(): boolean {
    return this.screenRect() !== null;
  }

  /** The rectangle in screen units, after every scale. */
  GetScaledRect(): RectResult | null {
    const rect = this.screenRect();
    return rect === null ? null : [rect.left, rect.bottom, rect.width, rect.height];
  }

  /**
   * Whether the pointer is inside the rectangle, its top, bottom, left and
   * right edges first moved up or right by the offsets given, in UI units.
   */
  IsMouseOver(top?: unknown, bottom?: unknown, left?: unknown, right?: unknown): boolean {
    const usage = `Usage: ${this.label()}:IsMouseOver([offsetTop, offsetBottom, offsetLeft, offsetRight])`;
    const rect = this.screenRect();
    if (rect === null) return false;
    const scale = this.GetEffectiveScale();
    const offset = (value: unknown) => optionalNumber(value, 0, usage) * scale;
    const { x, y } = this.system.input.cursor();
    return (
      x >= rect.left + offset(left) &&
      x <= rect.left + rect.width + offset(right) &&
      y >= rect.bottom + offset(bottom) &&
      y <= rect.bottom + rect.height + offset(top)
    );
  }

  /** Moves the solved rectangle by `x`, `y` UI units, as a pushed button does with its text. */
  setNudge(x: number, y: number): void {
    if (this.nudge[0] === x && this.nudge[1] === y) return;
    this.nudge = [x, y];
    this.system.invalidate();
  }

  /** The solved rectangle in screen units, or null when it does not resolve. */
  screenRect(): ScreenRect | null {
    if (this.cacheVersion !== this.system.version) {
      this.cachedRect = this.solve();
      this.cacheVersion = this.system.version;
    }
    return this.cachedRect;
  }

  protected targetRect(relativeTo: Region | null): ScreenRect | null {
    return relativeTo === null ? this.system.screenRect() : relativeTo.screenRect();
  }

  private anchorEntries(anchor: Anchor, scale: number): { x: AxisEntry; y: AxisEntry } | null {
    const target = this.targetRect(anchor.relativeTo);
    if (target === null) return null;
    const [tx, ty] = pointPosition(target, anchor.relativePoint);
    const [fx, fy] = POINT_FACTORS[anchor.point];
    return {
      x: { factor: fx, position: tx + anchor.x * scale },
      y: { factor: fy, position: ty + anchor.y * scale },
    };
  }

  protected solve(): ScreenRect | null {
    const scale = this.GetEffectiveScale();
    const xs: AxisEntry[] = [];
    const ys: AxisEntry[] = [];
    for (const anchor of this.anchors) {
      const entries = this.anchorEntries(anchor, scale);
      if (entries === null) return null;
      xs.push(entries.x);
      ys.push(entries.y);
    }
    const [x, y] = [xs[0], ys[0]];
    if (x === undefined || y === undefined) return null;
    const below = (factor: number, kept: number) => factor < kept;
    const above = (factor: number, kept: number) => factor > kept;
    const [xLo, xHi] = [edgeEntry(xs, x, below), edgeEntry(xs, x, above)];
    const [yLo, yHi] = [edgeEntry(ys, y, below), edgeEntry(ys, y, above)];
    const horizontal = solveAxis(xLo, xHi, () => this.intrinsicWidth() * scale);
    const vertical = solveAxis(yLo, yHi, () => this.intrinsicHeight(horizontal.size / scale) * scale);
    const [nudgeX, nudgeY] = this.nudge;
    return { left: horizontal.start + nudgeX * scale, bottom: vertical.start + nudgeY * scale, width: horizontal.size, height: vertical.size };
  }

  /** This object as a snapshot node. */
  snapshotNode(): FrameNode {
    const rect = this.screenRect();
    return {
      id: this.id,
      name: this.name,
      objectType: this.GetObjectType(),
      parentId: this.parentFrame?.id ?? null,
      rect: rect === null ? null : { ...rect },
      anchors: this.anchors.map((anchor) => ({
        point: anchor.point,
        relativeTo: anchor.relativeTo?.id ?? null,
        relativePoint: anchor.relativePoint,
        x: anchor.x,
        y: anchor.y,
      })),
      shown: this.shown,
      visible: this.IsVisible(),
      alpha: this.GetEffectiveAlpha(),
      effectiveScale: this.GetEffectiveScale(),
      strata: null,
      level: null,
      drawLayer: null,
      subLevel: null,
      clipsChildren: false,
      mouseEnabled: false,
      text: null,
      textColor: null,
      font: null,
      fontHeight: null,
      fontFlags: null,
      stringWidth: null,
      stringHeight: null,
      justifyH: null,
      justifyV: null,
      texture: null,
      atlas: null,
      colorTexture: null,
      texCoords: null,
      vertexColor: null,
      line: null,
      owner: this.createdBy,
      ...(this.shownBy === null ? {} : { shownBy: this.shownBy }),
    };
  }
}

/** Textures, lines, masks and fontstrings: regions drawn inside a frame. */
export abstract class LayeredRegion extends Region {
  declare protected parentFrame: Frame;
  private drawLayer: DrawLayer;
  private subLevel: number;
  private vertexColor: Color = WHITE;

  constructor(system: FrameSystem, name: string | null, parent: Frame, drawLayer: DrawLayer, subLevel: number) {
    super(system, name, parent);
    this.drawLayer = drawLayer;
    this.subLevel = subLevel;
    parent.attachRegion(this);
  }

  override GetParent(): Frame {
    return this.parentFrame;
  }

  SetParent(parent: unknown): void {
    const frame = this.system.resolveFrame(parent);
    if (frame === null) throw new WidgetError(`Usage: ${this.label()}:SetParent(parent)`);
    this.parentFrame.detachRegion(this);
    this.parentFrame = frame;
    frame.attachRegion(this);
    this.system.invalidate();
  }

  SetDrawLayer(layer: unknown, subLevel?: unknown): void {
    [this.drawLayer, this.subLevel] = checkDrawLayer(layer, subLevel, `Usage: ${this.label()}:SetDrawLayer(layer [, sublevel])`);
  }

  GetDrawLayer(): [layer: DrawLayer, subLevel: number] {
    return [this.drawLayer, this.subLevel];
  }

  SetVertexColor(...args: unknown[]): void {
    this.vertexColor = checkColor(args, `Usage: ${this.label()}:SetVertexColor(r, g, b [, a])`);
  }

  GetVertexColor(): ColorResult {
    return colorResult(this.vertexColor);
  }

  override snapshotNode(): FrameNode {
    return {
      ...super.snapshotNode(),
      drawLayer: this.drawLayer,
      subLevel: this.subLevel,
      vertexColor: { ...this.vertexColor },
    };
  }
}

type TexCoords = [number, number, number, number, number, number, number, number];

const BLEND_MODES = ["DISABLE", "BLEND", "ALPHAKEY", "ADD", "MOD"] as const;
const WRAP_MODES = ["CLAMP", "REPEAT", "MIRROR", "CLAMPTOBLACK", "CLAMPTOBLACKADDITIVE", "CLAMPTOWHITE"] as const;
const FILTER_MODES = ["LINEAR", "TRILINEAR", "NEAREST"] as const;

type WrapMode = (typeof WRAP_MODES)[number];

export abstract class TextureBase extends LayeredRegion {
  private file: string | number | null = null;
  private atlas: string | null = null;
  private color: Color | null = null;
  private texCoords: TexCoords = [0, 0, 0, 1, 1, 0, 1, 1];
  private blendMode: (typeof BLEND_MODES)[number] = "BLEND";
  private desaturation = 0;
  private rotation = 0;
  private wrapModes: readonly [horizontal: WrapMode, vertical: WrapMode] = ["CLAMP", "CLAMP"];
  private filterMode: (typeof FILTER_MODES)[number] = "LINEAR";
  private horizTile = false;
  private vertTile = false;
  private snapToPixelGrid = true;
  private texelSnappingBias = 0;
  private readonly masks = new Set<MaskTexture>();

  /** The filter mode is checked and kept; nothing reads it back. A wrap mode of true is `REPEAT` and false is `CLAMP`. */
  SetTexture(file: unknown, horizWrap?: unknown, vertWrap?: unknown, filterMode?: unknown): boolean {
    const usage = `Usage: ${this.label()}:SetTexture(file [, horizWrap, vertWrap, filterMode])`;
    if (file !== undefined && file !== null && typeof file !== "string" && typeof file !== "number") throw new WidgetError(usage);
    const wrap = (mode: unknown): WrapMode => {
      if (mode === undefined || mode === null || mode === false) return "CLAMP";
      return mode === true ? "REPEAT" : checkEnum(mode, WRAP_MODES, usage);
    };
    this.wrapModes = [wrap(horizWrap), wrap(vertWrap)];
    this.filterMode = filterMode === undefined || filterMode === null ? "LINEAR" : checkEnum(filterMode, FILTER_MODES, usage);
    this.file = file ?? null;
    this.atlas = null;
    this.color = null;
    this.system.invalidate();
    return true;
  }

  GetTexture(): string | number | null {
    return this.file;
  }

  /**
   * A known atlas draws its sheet's file with the atlas rectangle as tex
   * coords, and with `useAtlasSize` true resizes the texture to the atlas.
   * An unknown atlas keeps only its name. Nil clears the atlas.
   */
  SetAtlas(atlas: unknown, useAtlasSize?: unknown): void {
    if (atlas === undefined || atlas === null) {
      this.atlas = null;
      this.system.invalidate();
      return;
    }
    if (typeof atlas !== "string") throw new WidgetError(`Usage: ${this.label()}:SetAtlas(atlas [, useAtlasSize])`);
    const known = this.system.textures.atlas(atlas);
    this.atlas = atlas;
    this.file = known?.file ?? null;
    this.color = null;
    if (known !== null) {
      const [left, right, top, bottom] = [known.left / known.sheetWidth, known.right / known.sheetWidth, known.top / known.sheetHeight, known.bottom / known.sheetHeight];
      this.texCoords = [left, top, left, bottom, right, top, right, bottom];
      if (luaTruthy(useAtlasSize)) {
        this.explicitWidth = known.width;
        this.explicitHeight = known.height;
      }
    }
    this.system.invalidate();
  }

  GetAtlas(): string | null {
    return this.atlas;
  }

  SetColorTexture(...args: unknown[]): void {
    this.color = checkColor(args, `Usage: ${this.label()}:SetColorTexture(r, g, b [, a])`);
    this.file = null;
    this.atlas = null;
    this.system.invalidate();
  }

  /** `(left, right, top, bottom)` or the eight corner coordinates `ULx, ULy, LLx, LLy, URx, URy, LRx, LRy`. */
  SetTexCoord(...args: unknown[]): void {
    const usage = `Usage: ${this.label()}:SetTexCoord(left, right, top, bottom)`;
    const n = (index: number) => checkNumber(args[index], usage);
    if (args.length >= 8) {
      this.texCoords = [n(0), n(1), n(2), n(3), n(4), n(5), n(6), n(7)];
      return;
    }
    const [left, right, top, bottom] = [n(0), n(1), n(2), n(3)];
    this.texCoords = [left, top, left, bottom, right, top, right, bottom];
  }

  GetTexCoord(): TexCoords {
    return [...this.texCoords];
  }

  SetBlendMode(mode: unknown): void {
    this.blendMode = checkEnum(mode, BLEND_MODES, `Usage: ${this.label()}:SetBlendMode("mode")`);
  }

  GetBlendMode(): string {
    return this.blendMode;
  }

  SetDesaturated(desaturated: unknown): boolean {
    this.desaturation = luaTruthy(desaturated) ? 1 : 0;
    return true;
  }

  IsDesaturated(): boolean {
    return this.desaturation > 0;
  }

  SetDesaturation(desaturation: unknown): void {
    this.desaturation = Math.min(1, Math.max(0, checkNumber(desaturation, `Usage: ${this.label()}:SetDesaturation(desaturation)`)));
  }

  GetDesaturation(): number {
    return this.desaturation;
  }

  AddMaskTexture(mask: unknown): void {
    if (!(mask instanceof MaskTexture)) throw new WidgetError(`Usage: ${this.label()}:AddMaskTexture(maskTexture)`);
    this.masks.add(mask);
  }

  RemoveMaskTexture(mask: unknown): void {
    if (!(mask instanceof MaskTexture)) throw new WidgetError(`Usage: ${this.label()}:RemoveMaskTexture(maskTexture)`);
    this.masks.delete(mask);
  }

  GetNumMaskTextures(): number {
    return this.masks.size;
  }

  /** 1-based, in the order the masks were added. */
  GetMaskTexture(index: unknown): MaskTexture | null {
    return [...this.masks][checkNumber(index, `Usage: ${this.label()}:GetMaskTexture(index)`) - 1] ?? null;
  }

  /** Radians, counter-clockwise. */
  SetRotation(radians: unknown): void {
    this.rotation = checkNumber(radians, `Usage: ${this.label()}:SetRotation(radians)`);
  }

  GetRotation(): number {
    return this.rotation;
  }

  SetHorizTile(tile: unknown): void {
    this.horizTile = luaTruthy(tile);
  }

  GetHorizTile(): boolean {
    return this.horizTile;
  }

  SetVertTile(tile: unknown): void {
    this.vertTile = luaTruthy(tile);
  }

  GetVertTile(): boolean {
    return this.vertTile;
  }

  SetSnapToPixelGrid(snap: unknown): void {
    this.snapToPixelGrid = luaTruthy(snap);
  }

  IsSnappingToPixelGrid(): boolean {
    return this.snapToPixelGrid;
  }

  SetTexelSnappingBias(bias: unknown): void {
    this.texelSnappingBias = checkNumber(bias, `Usage: ${this.label()}:SetTexelSnappingBias(bias)`);
  }

  GetTexelSnappingBias(): number {
    return this.texelSnappingBias;
  }

  private fileSize(): TextureSize | null {
    return this.file === null || this.atlas !== null ? null : this.system.textures.textureInfo("file", String(this.file));
  }

  protected override intrinsicWidth(): number {
    return this.explicitWidth > 0 ? this.explicitWidth : (this.fileSize()?.width ?? this.explicitWidth);
  }

  protected override intrinsicHeight(_width: number): number {
    return this.explicitHeight > 0 ? this.explicitHeight : (this.fileSize()?.height ?? this.explicitHeight);
  }

  override snapshotNode(): FrameNode {
    return {
      ...super.snapshotNode(),
      texture: this.file === null ? null : String(this.file),
      atlas: this.atlas,
      colorTexture: this.color === null ? null : { ...this.color },
      texCoords: [...this.texCoords],
      ...(this.horizTile ? { horizTile: true } : {}),
      ...(this.vertTile ? { vertTile: true } : {}),
      ...(this.wrapModes[0] === "CLAMP" ? {} : { horizWrap: this.wrapModes[0] }),
      ...(this.wrapModes[1] === "CLAMP" ? {} : { vertWrap: this.wrapModes[1] }),
      ...(this.blendMode === "BLEND" ? {} : { blendMode: this.blendMode }),
      ...(this.desaturation === 0 ? {} : { desaturation: this.desaturation }),
      ...(this.rotation === 0 ? {} : { rotation: this.rotation }),
    };
  }
}

export class Texture extends TextureBase {
  private placement: { owner: Region; place: (width: number, height: number) => ScreenRect | null } | null = null;

  protected objectTypes(): ObjectTypes {
    return TEXTURE_TYPES;
  }

  /** Hands the texture's rectangle to `owner`, which computes it from the texture's own size: a slider's thumb or a status bar's bar. */
  placeWith(owner: Region, place: (width: number, height: number) => ScreenRect | null): void {
    this.placement = { owner, place };
    this.system.invalidate();
  }

  protected override anchorTargets(): Region[] {
    return this.placement === null ? super.anchorTargets() : [this.placement.owner];
  }

  protected override solve(): ScreenRect | null {
    if (this.placement === null) return super.solve();
    const scale = this.GetEffectiveScale();
    const width = this.intrinsicWidth() * scale;
    return this.placement.place(width, this.intrinsicHeight(width) * scale);
  }
}

export class MaskTexture extends TextureBase {
  protected objectTypes(): ObjectTypes {
    return MASK_TEXTURE_TYPES;
  }
}

interface Endpoint {
  readonly relativePoint: AnchorPoint;
  readonly relativeTo: Region | null;
  readonly x: number;
  readonly y: number;
}

export type EndpointResult = [relativePoint: AnchorPoint, relativeTo: Region | null, x: number, y: number];

/**
 * A line between two anchored endpoints. Its rect is the bounding box of the
 * endpoints widened by half the thickness on each side, across the line.
 */
export class Line extends TextureBase {
  private start: Endpoint | null = null;
  private end: Endpoint | null = null;
  private thickness = 1;

  protected objectTypes(): ObjectTypes {
    return LINE_TYPES;
  }

  private parseEndpoint(method: string, args: readonly unknown[]): Endpoint {
    const relativePoint = checkEnum(args[0], AnchorPointSchema.options, `${this.label()}:${method}(): Invalid region point ${String(args[0])}`);
    let rest = args.slice(1);
    let relativeTo: Region | null = this.parentFrame;
    if (rest.length > 0 && typeof rest[0] !== "number") {
      relativeTo = this.resolveRelative(rest[0], method);
      rest = rest.slice(1);
    }
    const usage = `Usage: ${this.label()}:${method}(relativePoint, relativeTo [, offsetX, offsetY])`;
    this.checkAnchorTarget(method, relativeTo);
    return { relativePoint, relativeTo, x: optionalNumber(rest[0], 0, usage), y: optionalNumber(rest[1], 0, usage) };
  }

  SetStartPoint(...args: unknown[]): void {
    this.start = this.parseEndpoint("SetStartPoint", args);
    this.system.invalidate();
  }

  SetEndPoint(...args: unknown[]): void {
    this.end = this.parseEndpoint("SetEndPoint", args);
    this.system.invalidate();
  }

  GetStartPoint(): EndpointResult | null {
    return this.start === null ? null : [this.start.relativePoint, this.start.relativeTo, this.start.x, this.start.y];
  }

  GetEndPoint(): EndpointResult | null {
    return this.end === null ? null : [this.end.relativePoint, this.end.relativeTo, this.end.x, this.end.y];
  }

  SetThickness(thickness: unknown): void {
    this.thickness = checkNumber(thickness, `Usage: ${this.label()}:SetThickness(thickness)`);
    this.system.invalidate();
  }

  GetThickness(): number {
    return this.thickness;
  }

  protected override anchorTargets(): Region[] {
    return [this.start, this.end].flatMap((endpoint) => (endpoint?.relativeTo ? [endpoint.relativeTo] : []));
  }

  private endpointPosition(endpoint: Endpoint, scale: number): [number, number] | null {
    const target = this.targetRect(endpoint.relativeTo);
    if (target === null) return null;
    const [x, y] = pointPosition(target, endpoint.relativePoint);
    return [x + endpoint.x * scale, y + endpoint.y * scale];
  }

  override snapshotNode(): FrameNode {
    const node = super.snapshotNode();
    if (this.start === null || this.end === null) return node;
    const scale = this.GetEffectiveScale();
    const a = this.endpointPosition(this.start, scale);
    const b = this.endpointPosition(this.end, scale);
    if (a === null || b === null) return node;
    return {
      ...node,
      line: { start: { x: a[0], y: a[1] }, end: { x: b[0], y: b[1] }, thickness: this.thickness * scale },
    };
  }

  protected override solve(): ScreenRect | null {
    if (this.start === null || this.end === null) return null;
    const scale = this.GetEffectiveScale();
    const a = this.endpointPosition(this.start, scale);
    const b = this.endpointPosition(this.end, scale);
    if (a === null || b === null) return null;
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const length = Math.hypot(dx, dy);
    const half = (this.thickness * scale) / 2;
    const padX = length === 0 ? 0 : (half * Math.abs(dy)) / length;
    const padY = length === 0 ? 0 : (half * Math.abs(dx)) / length;
    return {
      left: Math.min(a[0], b[0]) - padX,
      bottom: Math.min(a[1], b[1]) - padY,
      width: Math.abs(dx) + 2 * padX,
      height: Math.abs(dy) + 2 * padY,
    };
  }
}

const EMPTY_TEXT_SIZE = 1;

/**
 * Text region. Without an explicit width (or two horizontal anchors) it takes
 * the width of its text; without an explicit height it takes the height of
 * its text laid out at its resolved width. Without text it is one unit wide
 * and high. Its font, colour, shadow,
 * justification and spacing come from `SetFont` and the other setters, and
 * from its font object for whatever they have not set.
 */
export class FontString extends LayeredRegion {
  protected readonly style: FontProperties = new FontProperties("CENTER");
  protected text = "";
  private wordWrap = true;
  private nonSpaceWrap = false;
  private indentedWordWrap = false;
  private maxLines = 0;
  private textScale = 1;

  protected objectTypes(): ObjectTypes {
    return FONT_STRING_TYPES;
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

  SetFontHeight(height: unknown): void {
    this.style.setFontHeight(this.label(), "SetFontHeight", height);
    this.system.invalidate();
  }

  SetTextHeight(height: unknown): void {
    this.style.setFontHeight(this.label(), "SetTextHeight", height);
    this.system.invalidate();
  }

  GetFontHeight(): number | null {
    return this.style.font()?.height ?? null;
  }

  /** The height of one line: the font height. */
  GetLineHeight(): number {
    return this.style.font()?.height ?? 0;
  }

  /** Text is laid out and measured at its font height times this scale. */
  SetTextScale(scale: unknown): void {
    this.textScale = checkNumber(scale, `Usage: ${this.label()}:SetTextScale(scale)`);
    this.system.invalidate();
  }

  GetTextScale(): number {
    return this.textScale;
  }

  /** Follows `font`, a font object or its global name, for whatever this string does not set itself. */
  SetFontObject(font: unknown): void {
    this.style.setObject(this.system.resolveOptionalFont(font, `Usage: ${this.label()}:SetFontObject(fontObject)`));
    this.system.invalidate();
  }

  GetFontObject(): Font | null {
    return this.style.object;
  }

  SetText(text: unknown): void {
    if (this.style.font() === null) throw new WidgetError(`${this.label()}:SetText(): Font not set`);
    if (text === undefined || text === null) this.text = "";
    else if (typeof text === "string" || typeof text === "number") this.text = String(text);
    else throw new WidgetError(`Usage: ${this.label()}:SetText(text)`);
    this.system.invalidate();
  }

  GetText(): string {
    return this.text;
  }

  ClearText(): void {
    this.text = "";
    this.system.invalidate();
  }

  /** Sets the text, then the height to that of the text laid out at the current width. */
  SetTextToFit(text: unknown): void {
    this.SetText(text);
    this.explicitHeight = 0;
    this.system.invalidate();
    this.SetHeight(this.GetStringHeight());
  }

  /** True when the text is cut short: lines past the line limit, an unwrapped line wider than the string, or more text than its height holds. */
  IsTruncated(): boolean {
    const font = this.layoutFont();
    if (font === null || this.text === "") return false;
    const bound = this.boundWidth();
    const options = { maxWidth: bound, wordWrap: this.wordWrap, maxLines: 0, spacing: this.style.spacing() };
    const full = layoutText(this.system.measurer, this.text, font, options);
    if (this.maxLines > 0 && full.lineWidths.length > this.maxLines) return true;
    if (bound !== null && !this.wordWrap && layoutText(this.system.measurer, this.text, font, { ...options, maxWidth: null }).width > bound) return true;
    const rect = this.screenRect();
    return rect !== null && full.height > rect.height / this.GetEffectiveScale() + 0.001;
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
    return colorResult(this.style.shadowColor());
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

  GetJustifyH(): string {
    return this.style.justifyH();
  }

  SetJustifyV(justify: unknown): void {
    this.style.setJustifyV(this.label(), justify);
  }

  GetJustifyV(): string {
    return this.style.justifyV();
  }

  SetWordWrap(wrap: unknown): void {
    this.wordWrap = luaTruthy(wrap);
    this.system.invalidate();
  }

  CanWordWrap(): boolean {
    return this.wordWrap;
  }

  SetNonSpaceWrap(wrap: unknown): void {
    this.nonSpaceWrap = luaTruthy(wrap);
    this.system.invalidate();
  }

  CanNonSpaceWrap(): boolean {
    return this.nonSpaceWrap;
  }

  SetIndentedWordWrap(indented: unknown): void {
    this.indentedWordWrap = luaTruthy(indented);
  }

  GetIndentedWordWrap(): boolean {
    return this.indentedWordWrap;
  }

  SetMaxLines(maxLines: unknown): void {
    this.maxLines = Math.max(0, Math.trunc(checkNumber(maxLines, `Usage: ${this.label()}:SetMaxLines(maxLines)`)));
    this.system.invalidate();
  }

  GetMaxLines(): number {
    return this.maxLines;
  }

  SetSpacing(spacing: unknown): void {
    this.style.setSpacing(this.label(), spacing);
    this.system.invalidate();
  }

  GetSpacing(): number {
    return this.style.spacing();
  }

  private layoutFont(): FontSpec | null {
    const font = this.style.font();
    return font === null || this.textScale === 1 ? font : { ...font, height: font.height * this.textScale };
  }

  private layout(maxWidth: number | null): TextLayout {
    const font = this.layoutFont();
    if (font === null) return { lineWidths: [], width: 0, height: 0 };
    return layoutText(this.system.measurer, this.text, font, {
      maxWidth,
      wordWrap: this.wordWrap,
      maxLines: this.maxLines,
      spacing: this.style.spacing(),
    });
  }

  private boundWidth(): number | null {
    const rect = this.screenRect();
    if (rect !== null) return rect.width / this.GetEffectiveScale();
    return this.explicitWidth > 0 ? this.explicitWidth : null;
  }

  protected override intrinsicWidth(): number {
    if (this.explicitWidth > 0) return this.explicitWidth;
    return this.text === "" ? EMPTY_TEXT_SIZE : this.layout(null).width;
  }

  protected override intrinsicHeight(width: number): number {
    if (this.explicitHeight > 0) return this.explicitHeight;
    return this.text === "" ? EMPTY_TEXT_SIZE : this.layout(width).height;
  }

  GetStringWidth(): number {
    return this.layout(this.boundWidth()).width;
  }

  GetStringHeight(): number {
    return this.layout(this.boundWidth()).height;
  }

  GetUnboundedStringWidth(): number {
    return this.layout(null).width;
  }

  GetNumLines(): number {
    return this.layout(this.boundWidth()).lineWidths.length;
  }

  override snapshotNode(): FrameNode {
    const font = this.style.font();
    return {
      ...super.snapshotNode(),
      text: this.text,
      textColor: { ...this.style.color() },
      font: font?.path ?? null,
      fontHeight: font?.height ?? null,
      fontFlags: font?.flags ?? null,
      stringWidth: this.GetStringWidth() * this.GetEffectiveScale(),
      stringHeight: this.GetStringHeight() * this.GetEffectiveScale(),
      justifyH: this.style.justifyH(),
      justifyV: this.style.justifyV(),
    };
  }
}
