import { AnchorPointSchema, type AnchorPoint, type Color } from "@wow-storybook/contracts";
import { checkColor, checkEnum, checkNumber, colorResult, luaTruthy, optionalNumber, optionalString, type ColorResult } from "./args.ts";
import { WidgetError } from "./errors.ts";
import { Region, objectTypes, type ObjectTypes } from "./region.ts";

const LOOP_TYPES = ["NONE", "REPEAT", "BOUNCE"] as const;
const SMOOTHING_TYPES = ["NONE", "IN", "OUT", "IN_OUT", "OUT_IN"] as const;

const SCRIPT_OBJECT_TYPES = objectTypes(objectTypes(null, "Object"), "ScriptObject");
const ANIMATION_GROUP_TYPES = objectTypes(SCRIPT_OBJECT_TYPES, "AnimationGroup");
const ANIMATION_TYPES = objectTypes(SCRIPT_OBJECT_TYPES, "Animation");

/**
 * Animations are not played: they exist so that code can build, configure and
 * query them. `Play`, `Restart`, `Pause`, `Stop` and `Finish` leave every
 * target as it is, `IsPlaying` and `IsDone` stay false, and no script runs.
 */
abstract class Animatable {
  private readonly name: string | null;

  constructor(name: string | null) {
    this.name = name;
  }

  protected abstract objectTypes(): ObjectTypes;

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

  IsForbidden(): boolean {
    return false;
  }

  Play(): void {}

  Restart(): void {}

  Pause(): void {}

  Stop(): void {}

  /** `SetPlaying(true)` is `Play`, `SetPlaying(false)` is `Stop`. */
  SetPlaying(_play: unknown): void {}

  IsPlaying(): boolean {
    return false;
  }

  IsPaused(): boolean {
    return false;
  }

  IsDone(): boolean {
    return false;
  }

  GetProgress(): number {
    return 0;
  }

  GetElapsed(): number {
    return 0;
  }
}

/** A set of animations on one region, created with `CreateAnimationGroup`. */
export class AnimationGroup extends Animatable {
  private readonly owner: Region;
  private readonly animations: Animation[] = [];
  private looping: (typeof LOOP_TYPES)[number] = "NONE";
  private toFinalAlpha = false;
  private speed = 1;

  constructor(owner: Region, name: string | null) {
    super(name);
    this.owner = owner;
  }

  protected objectTypes(): ObjectTypes {
    return ANIMATION_GROUP_TYPES;
  }

  GetParent(): Region {
    return this.owner;
  }

  /** `type` is one of the animation types (`"Alpha"`, `"Translation"`, ...), `"Animation"` when nil. Templates are not applied. */
  CreateAnimation(type?: unknown, name?: unknown): Animation {
    const usage = `Usage: ${this.label()}:CreateAnimation([type, name, inherits])`;
    const wanted = optionalString(type, usage) ?? "Animation";
    const constructor = ANIMATION_CONSTRUCTORS.get(wanted.toLowerCase());
    if (constructor === undefined) throw new WidgetError(`CreateAnimation: Unknown animation type ${wanted}`);
    return new constructor(this, optionalString(name, usage));
  }

  /** Called by an animation when it is created in or moved to this group. */
  attach(animation: Animation): void {
    this.animations.push(animation);
  }

  /** Called by an animation when it moves to another group. */
  detach(animation: Animation): void {
    this.animations.splice(this.animations.indexOf(animation), 1);
  }

  GetAnimations(): Animation[] {
    return [...this.animations];
  }

  RemoveAnimations(): void {
    this.animations.length = 0;
  }

  Finish(): void {}

  IsPendingFinish(): boolean {
    return false;
  }

  IsReverse(): boolean {
    return false;
  }

  SetLooping(looping: unknown): void {
    this.looping = checkEnum(looping, LOOP_TYPES, `Usage: ${this.label()}:SetLooping(loopType)`);
  }

  GetLooping(): string {
    return this.looping;
  }

  GetLoopState(): string {
    return "NONE";
  }

  /** The longest start delay, duration and end delay of any animation, in order steps run one after another. */
  GetDuration(): number {
    const orders = new Map<number, number>();
    for (const animation of this.animations) {
      const order = animation.GetOrder();
      orders.set(order, Math.max(orders.get(order) ?? 0, animation.totalTime()));
    }
    return [...orders.values()].reduce((sum, time) => sum + time, 0);
  }

  SetToFinalAlpha(toFinal: unknown): void {
    this.toFinalAlpha = luaTruthy(toFinal);
  }

  IsSetToFinalAlpha(): boolean {
    return this.toFinalAlpha;
  }

  SetAnimationSpeedMultiplier(speed: unknown): void {
    this.speed = checkNumber(speed, `Usage: ${this.label()}:SetAnimationSpeedMultiplier(speedMultiplier)`);
  }

  GetAnimationSpeedMultiplier(): number {
    return this.speed;
  }
}

type AnimationConstructor = new (group: AnimationGroup, name: string | null) => Animation;

/** One animation of a group. Its target is the region set with `SetTarget`, else the group's region. */
export class Animation extends Animatable {
  private group: AnimationGroup;
  private duration = 0;
  private startDelay = 0;
  private endDelay = 0;
  private order = 1;
  private smoothing: (typeof SMOOTHING_TYPES)[number] = "NONE";
  private target: Region | null = null;

  constructor(group: AnimationGroup, name: string | null) {
    super(name);
    this.group = group;
    group.attach(this);
  }

  protected objectTypes(): ObjectTypes {
    return ANIMATION_TYPES;
  }

  GetParent(): AnimationGroup {
    return this.group;
  }

  SetParent(group: unknown): void {
    if (!(group instanceof AnimationGroup)) throw new WidgetError(`Usage: ${this.label()}:SetParent(animationGroup)`);
    this.group.detach(this);
    this.group = group;
    group.attach(this);
  }

  GetRegionParent(): Region {
    return this.group.GetParent();
  }

  SetTarget(target: unknown): void {
    if (target === undefined || target === null) this.target = null;
    else if (target instanceof Region) this.target = target;
    else throw new WidgetError(`Usage: ${this.label()}:SetTarget(target)`);
  }

  GetTarget(): Region {
    return this.target ?? this.group.GetParent();
  }

  SetDuration(duration: unknown): void {
    this.duration = checkNumber(duration, `Usage: ${this.label()}:SetDuration(durationSec)`);
  }

  GetDuration(): number {
    return this.duration;
  }

  SetStartDelay(delay: unknown): void {
    this.startDelay = checkNumber(delay, `Usage: ${this.label()}:SetStartDelay(delaySec)`);
  }

  GetStartDelay(): number {
    return this.startDelay;
  }

  SetEndDelay(delay: unknown): void {
    this.endDelay = checkNumber(delay, `Usage: ${this.label()}:SetEndDelay(delaySec)`);
  }

  GetEndDelay(): number {
    return this.endDelay;
  }

  /** Start delay, duration and end delay together. */
  totalTime(): number {
    return this.startDelay + this.duration + this.endDelay;
  }

  SetOrder(order: unknown): void {
    this.order = Math.trunc(checkNumber(order, `Usage: ${this.label()}:SetOrder(newOrder)`));
  }

  GetOrder(): number {
    return this.order;
  }

  SetSmoothing(smoothing: unknown): void {
    this.smoothing = checkEnum(smoothing, SMOOTHING_TYPES, `Usage: ${this.label()}:SetSmoothing(weights)`);
  }

  GetSmoothing(): string {
    return this.smoothing;
  }

  GetSmoothProgress(): number {
    return 0;
  }

  IsDelaying(): boolean {
    return false;
  }

  IsStopped(): boolean {
    return true;
  }
}

class AlphaAnimation extends Animation {
  private fromAlpha = 0;
  private toAlpha = 0;

  protected override objectTypes(): ObjectTypes {
    return ALPHA_TYPES;
  }

  SetFromAlpha(alpha: unknown): void {
    this.fromAlpha = checkNumber(alpha, `Usage: ${this.label()}:SetFromAlpha(normalizedAlpha)`);
  }

  GetFromAlpha(): number {
    return this.fromAlpha;
  }

  SetToAlpha(alpha: unknown): void {
    this.toAlpha = checkNumber(alpha, `Usage: ${this.label()}:SetToAlpha(normalizedAlpha)`);
  }

  GetToAlpha(): number {
    return this.toAlpha;
  }
}

type Pair = [x: number, y: number];

function checkPair(x: unknown, y: unknown, usage: string): Pair {
  return [checkNumber(x, usage), checkNumber(y, usage)];
}

type OriginResult = [point: AnchorPoint, x: number, y: number];

class Origin {
  point: AnchorPoint = "CENTER";
  x = 0;
  y = 0;

  set(owner: string, point: unknown, x: unknown, y: unknown): void {
    const usage = `Usage: ${owner}:SetOrigin(point, originX, originY)`;
    this.point = checkEnum(point, AnchorPointSchema.options, usage);
    this.x = optionalNumber(x, 0, usage);
    this.y = optionalNumber(y, 0, usage);
  }

  get(): OriginResult {
    return [this.point, this.x, this.y];
  }
}

class TranslationAnimation extends Animation {
  private offset: Pair = [0, 0];

  protected override objectTypes(): ObjectTypes {
    return TRANSLATION_TYPES;
  }

  SetOffset(x: unknown, y: unknown): void {
    this.offset = checkPair(x, y, `Usage: ${this.label()}:SetOffset(offsetX, offsetY)`);
  }

  GetOffset(): Pair {
    return [...this.offset];
  }
}

class ScaleAnimation extends Animation {
  private scale: Pair = [1, 1];
  private scaleFrom: Pair = [1, 1];
  private scaleTo: Pair = [1, 1];
  private readonly origin = new Origin();

  protected override objectTypes(): ObjectTypes {
    return SCALE_TYPES;
  }

  SetScale(x: unknown, y: unknown): void {
    this.scale = checkPair(x, y, `Usage: ${this.label()}:SetScale(scaleX, scaleY)`);
  }

  GetScale(): Pair {
    return [...this.scale];
  }

  SetScaleFrom(x: unknown, y: unknown): void {
    this.scaleFrom = checkPair(x, y, `Usage: ${this.label()}:SetScaleFrom(scaleX, scaleY)`);
  }

  GetScaleFrom(): Pair {
    return [...this.scaleFrom];
  }

  SetScaleTo(x: unknown, y: unknown): void {
    this.scaleTo = checkPair(x, y, `Usage: ${this.label()}:SetScaleTo(scaleX, scaleY)`);
  }

  GetScaleTo(): Pair {
    return [...this.scaleTo];
  }

  SetOrigin(point: unknown, x: unknown, y: unknown): void {
    this.origin.set(this.label(), point, x, y);
  }

  GetOrigin(): OriginResult {
    return this.origin.get();
  }
}

class LineScaleAnimation extends ScaleAnimation {
  protected override objectTypes(): ObjectTypes {
    return LINE_SCALE_TYPES;
  }
}

class LineTranslationAnimation extends TranslationAnimation {
  protected override objectTypes(): ObjectTypes {
    return LINE_TRANSLATION_TYPES;
  }
}

class RotationAnimation extends Animation {
  private degrees = 0;
  private readonly origin = new Origin();

  protected override objectTypes(): ObjectTypes {
    return ROTATION_TYPES;
  }

  SetDegrees(degrees: unknown): void {
    this.degrees = checkNumber(degrees, `Usage: ${this.label()}:SetDegrees(angle)`);
  }

  GetDegrees(): number {
    return this.degrees;
  }

  SetRadians(radians: unknown): void {
    this.degrees = (checkNumber(radians, `Usage: ${this.label()}:SetRadians(angle)`) * 180) / Math.PI;
  }

  GetRadians(): number {
    return (this.degrees * Math.PI) / 180;
  }

  SetOrigin(point: unknown, x: unknown, y: unknown): void {
    this.origin.set(this.label(), point, x, y);
  }

  GetOrigin(): OriginResult {
    return this.origin.get();
  }
}

class TextureCoordTranslationAnimation extends TranslationAnimation {
  protected override objectTypes(): ObjectTypes {
    return TEXTURE_COORD_TRANSLATION_TYPES;
  }
}

class FlipBookAnimation extends Animation {
  private rows = 0;
  private columns = 0;
  private frames = 0;
  private frameWidth = 0;
  private frameHeight = 0;

  protected override objectTypes(): ObjectTypes {
    return FLIP_BOOK_TYPES;
  }

  private count(value: unknown, method: string): number {
    return Math.trunc(checkNumber(value, `Usage: ${this.label()}:${method}(value)`));
  }

  SetFlipBookRows(rows: unknown): void {
    this.rows = this.count(rows, "SetFlipBookRows");
  }

  GetFlipBookRows(): number {
    return this.rows;
  }

  SetFlipBookColumns(columns: unknown): void {
    this.columns = this.count(columns, "SetFlipBookColumns");
  }

  GetFlipBookColumns(): number {
    return this.columns;
  }

  SetFlipBookFrames(frames: unknown): void {
    this.frames = this.count(frames, "SetFlipBookFrames");
  }

  GetFlipBookFrames(): number {
    return this.frames;
  }

  SetFlipBookFrameWidth(width: unknown): void {
    this.frameWidth = checkNumber(width, `Usage: ${this.label()}:SetFlipBookFrameWidth(width)`);
  }

  GetFlipBookFrameWidth(): number {
    return this.frameWidth;
  }

  SetFlipBookFrameHeight(height: unknown): void {
    this.frameHeight = checkNumber(height, `Usage: ${this.label()}:SetFlipBookFrameHeight(height)`);
  }

  GetFlipBookFrameHeight(): number {
    return this.frameHeight;
  }
}

const WHITE: Color = { r: 1, g: 1, b: 1, a: 1 };

class VertexColorAnimation extends Animation {
  private startColor: Color = WHITE;
  private endColor: Color = WHITE;

  protected override objectTypes(): ObjectTypes {
    return VERTEX_COLOR_TYPES;
  }

  SetStartColor(...args: unknown[]): void {
    this.startColor = checkColor(args, `Usage: ${this.label()}:SetStartColor(r, g, b [, a])`);
  }

  GetStartColor(): ColorResult {
    return colorResult(this.startColor);
  }

  SetEndColor(...args: unknown[]): void {
    this.endColor = checkColor(args, `Usage: ${this.label()}:SetEndColor(r, g, b [, a])`);
  }

  GetEndColor(): ColorResult {
    return colorResult(this.endColor);
  }
}

class PathAnimation extends Animation {
  private curve = "NONE";

  protected override objectTypes(): ObjectTypes {
    return PATH_TYPES;
  }

  SetCurveType(curve: unknown): void {
    this.curve = checkEnum(curve, ["NONE", "SMOOTH"], `Usage: ${this.label()}:SetCurveType(curveType)`);
  }

  GetCurveType(): string {
    return this.curve;
  }
}

const ALPHA_TYPES = objectTypes(ANIMATION_TYPES, "Alpha");
const TRANSLATION_TYPES = objectTypes(ANIMATION_TYPES, "Translation");
const SCALE_TYPES = objectTypes(ANIMATION_TYPES, "Scale");
const LINE_SCALE_TYPES = objectTypes(SCALE_TYPES, "LineScale");
const LINE_TRANSLATION_TYPES = objectTypes(TRANSLATION_TYPES, "LineTranslation");
const ROTATION_TYPES = objectTypes(ANIMATION_TYPES, "Rotation");
const TEXTURE_COORD_TRANSLATION_TYPES = objectTypes(ANIMATION_TYPES, "TextureCoordTranslation");
const FLIP_BOOK_TYPES = objectTypes(ANIMATION_TYPES, "FlipBook");
const VERTEX_COLOR_TYPES = objectTypes(ANIMATION_TYPES, "VertexColor");
const PATH_TYPES = objectTypes(ANIMATION_TYPES, "Path");

const ANIMATION_CONSTRUCTORS = new Map<string, AnimationConstructor>([
  ["animation", Animation],
  ["alpha", AlphaAnimation],
  ["translation", TranslationAnimation],
  ["scale", ScaleAnimation],
  ["linescale", LineScaleAnimation],
  ["linetranslation", LineTranslationAnimation],
  ["rotation", RotationAnimation],
  ["texturecoordtranslation", TextureCoordTranslationAnimation],
  ["flipbook", FlipBookAnimation],
  ["vertexcolor", VertexColorAnimation],
  ["path", PathAnimation],
]);
