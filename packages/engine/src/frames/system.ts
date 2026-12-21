import { DEFAULT_SCREEN, type FrameNode, type FrameSnapshot } from "@wow-storybook/contracts";
import { optionalString } from "./args.ts";
import { WidgetError } from "./errors.ts";
import { Button, CheckButton, EditBox, Frame, ScrollFrame, Slider, StatusBar } from "./frame.ts";
import { Region, type ScreenRect } from "./region.ts";
import type { TextMeasurer } from "./text.ts";

type FrameConstructor = new (system: FrameSystem, name: string | null, parent: Frame | null) => Frame;

const FRAME_CONSTRUCTORS = new Map<string, FrameConstructor>([
  ["frame", Frame],
  ["button", Button],
  ["checkbutton", CheckButton],
  ["editbox", EditBox],
  ["scrollframe", ScrollFrame],
  ["slider", Slider],
  ["statusbar", StatusBar],
]);

export interface ScreenSize {
  readonly width: number;
  readonly height: number;
}

/**
 * The screen and every frame on it. Layout is solved lazily. Each change
 * that can move a rectangle bumps `version`, and each region re-solves on its
 * next read.
 */
export class FrameSystem {
  readonly screen: ScreenSize;
  readonly measurer: TextMeasurer;
  /** Frames without a parent, in creation order. */
  readonly rootFrames: Frame[] = [];
  readonly UIParent: Frame;
  private layoutVersion = 0;
  private lastId = 0;
  private readonly names = new Map<string, Region>();

  constructor(measurer: TextMeasurer, screen: ScreenSize = DEFAULT_SCREEN) {
    this.measurer = measurer;
    this.screen = screen;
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
    if (name !== null) this.names.set(name, region);
    this.lastId += 1;
    return this.lastId;
  }

  findByName(name: string): Region | undefined {
    return this.names.get(name);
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
    if (constructor === undefined) throw new WidgetError(`CreateFrame: Unknown frame type '${String(frameType)}'`);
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
