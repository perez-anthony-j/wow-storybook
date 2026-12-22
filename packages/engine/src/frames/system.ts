import { DEFAULT_SCREEN, type Atlas, type FrameNode, type FrameSnapshot, type NodeOwner } from "@wow-storybook/contracts";
import { optionalString } from "./args.ts";
import { UnknownFrameTypeError, WidgetError } from "./errors.ts";
import { Button, CheckButton } from "./button.ts";
import { Cooldown } from "./cooldown.ts";
import { EditBox } from "./editbox.ts";
import { Font } from "./fontobject.ts";
import { Frame } from "./frame.ts";
import { InputController } from "./input.ts";
import { Slider, StatusBar } from "./range.ts";
import { Region, type ScreenRect } from "./region.ts";
import { ScrollFrame } from "./scroll.ts";
import type { TextMeasurer } from "./text.ts";
import { GameTooltip } from "./tooltip.ts";

type FrameConstructor = new (system: FrameSystem, name: string | null, parent: Frame | null) => Frame;

const FRAME_CONSTRUCTORS = new Map<string, FrameConstructor>([
  ["frame", Frame],
  ["button", Button],
  ["checkbutton", CheckButton],
  ["editbox", EditBox],
  ["scrollframe", ScrollFrame],
  ["slider", Slider],
  ["statusbar", StatusBar],
  ["gametooltip", GameTooltip],
  ["cooldown", Cooldown],
]);

const DEFAULT_FONT_PATH = "Fonts\\FRIZQT__.TTF";
const DEFAULT_FONT_HEIGHT = 12;

export interface ScreenSize {
  readonly width: number;
  readonly height: number;
}

/** A texture file or atlas named by `SetTexture` or `SetAtlas`. */
export type TextureKind = "file" | "atlas";

/** Native size of a texture file or atlas in UI units. */
export interface TextureSize {
  readonly width: number;
  readonly height: number;
}

/**
 * Looks up the native size of a texture file (by path or file id) or atlas.
 * Returns null when the size is not known, and the texture then keeps its
 * explicit size.
 */
export interface TextureInfo {
  textureInfo(kind: TextureKind, name: string): TextureSize | null;
  /** The client atlas `SetAtlas` names, matched without regard to case, or null when it is not known. */
  atlas(name: string): Atlas | null;
}

/**
 * Runs the script `script` of `frame` with `args` after `self`, if the frame
 * has a handler for it, and is told of each region that is given a global
 * name so that it can publish it under that name.
 */
export interface ScriptHost {
  runScript(frame: Frame, script: string, args: readonly unknown[]): void;
  regionNamed(region: Region): void;
}

export const noScripts: ScriptHost = { runScript: () => {}, regionNamed: () => {} };

/** Says whose code is running now, for the owner of a node being created and for who shows a frame. */
export interface OwnerSource {
  running(): NodeOwner;
}

export const CLIENT_OWNER: NodeOwner = { kind: "client", addon: null };

const clientOwners: OwnerSource = { running: () => CLIENT_OWNER };

export const unknownTextureInfo: TextureInfo = { textureInfo: () => null, atlas: () => null };

/**
 * The screen and every frame on it. Layout is solved lazily. Each change
 * that can move a rectangle bumps `version`, and each region re-solves on its
 * next read.
 */
export class FrameSystem {
  readonly screen: ScreenSize;
  readonly measurer: TextMeasurer;
  readonly textures: TextureInfo;
  /** Frames without a parent, in creation order. */
  readonly rootFrames: Frame[] = [];
  readonly UIParent: Frame;
  readonly input: InputController;
  /** The font object of a Button's text, and of tooltip lines, until something else is given. */
  readonly defaultFont: Font;
  /** Where widget events such as `OnClick` and `OnValueChanged` go; replaced by whoever runs the scripts. */
  scripts: ScriptHost = noScripts;
  /** Who owns each node created from now on; replaced by whoever runs the code. */
  owners: OwnerSource = clientOwners;
  private layoutVersion = 0;
  private lastId = 0;
  private readonly names = new Map<string, Region>();
  private readonly fonts = new Map<string, Font>();

  constructor(measurer: TextMeasurer, screen: ScreenSize = DEFAULT_SCREEN, textures: TextureInfo = unknownTextureInfo) {
    this.measurer = measurer;
    this.screen = screen;
    this.textures = textures;
    this.input = new InputController(this);
    this.defaultFont = new Font(this, null);
    this.defaultFont.SetFont(DEFAULT_FONT_PATH, DEFAULT_FONT_HEIGHT, "");
    this.UIParent = new Frame(this, "UIParent", null);
    this.UIParent.SetAllPoints();
  }

  get version(): number {
    return this.layoutVersion;
  }

  invalidate(): void {
    this.layoutVersion += 1;
  }

  /** Assigns the next id and records the global name. */
  register(region: Region, name: string | null): number {
    if (name !== null) {
      this.names.set(name, region);
      this.scripts.regionNamed(region);
    }
    this.lastId += 1;
    return this.lastId;
  }

  findByName(name: string): Region | undefined {
    return this.names.get(name);
  }

  /** Records a named font object so it can be found by that name. */
  registerFont(font: Font, name: string | null): void {
    if (name !== null) this.fonts.set(name, font);
  }

  findFont(name: string): Font | undefined {
    return this.fonts.get(name);
  }

  /** Nil gives null; anything else must be a font object or the name of one or `usage` is thrown. */
  resolveOptionalFont(value: unknown, usage: string): Font | null {
    if (value === undefined || value === null) return null;
    const font = value instanceof Font ? value : typeof value === "string" ? this.fonts.get(value) : undefined;
    if (font === undefined) throw new WidgetError(usage);
    return font;
  }

  /** A frame given as an object or a global name, or null when it is neither. */
  resolveFrame(value: unknown): Frame | null {
    if (value instanceof Region) return value.asFrame();
    if (typeof value === "string") return this.findByName(value)?.asFrame() ?? null;
    return null;
  }

  /** Nil gives null; anything else must name a frame or `usage` is thrown. */
  resolveOptionalFrame(value: unknown, usage: string): Frame | null {
    if (value === undefined || value === null) return null;
    const frame = this.resolveFrame(value);
    if (frame === null) throw new WidgetError(usage);
    return frame;
  }

  screenRect(): ScreenRect {
    return { left: 0, bottom: 0, width: this.screen.width, height: this.screen.height };
  }

  CreateFrame(frameType: unknown, name?: unknown, parent?: unknown): Frame {
    const usage = "Usage: CreateFrame(frameType [, name, parent, template, id])";
    const constructor = typeof frameType === "string" ? FRAME_CONSTRUCTORS.get(frameType.toLowerCase()) : undefined;
    if (constructor === undefined) throw new UnknownFrameTypeError(`CreateFrame: Unknown frame type '${String(frameType)}'`);
    const frameName = optionalString(name, usage);
    return new constructor(this, frameName, this.resolveOptionalFrame(parent, usage));
  }

  /** Every frame, parents before children. */
  allFrames(): Frame[] {
    const frames: Frame[] = [];
    const visit = (frame: Frame) => {
      frames.push(frame);
      frame.GetChildren().forEach(visit);
    };
    this.rootFrames.forEach(visit);
    return frames;
  }

  snapshot(): FrameSnapshot {
    const nodes: FrameNode[] = [];
    for (const frame of this.allFrames()) {
      nodes.push(frame.snapshotNode());
      for (const region of frame.GetRegions()) nodes.push(region.snapshotNode());
    }
    return { screen: { width: this.screen.width, height: this.screen.height }, nodes };
  }
}
