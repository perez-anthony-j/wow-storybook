import { FrameStrataSchema, type AnchorPoint } from "@wow-storybook/contracts";
import { Button } from "./button.ts";
import { EditBox } from "./editbox.ts";
import type { Frame } from "./frame.ts";
import { Slider } from "./range.ts";
import type { ScreenRect } from "./region.ts";
import type { FrameSystem } from "./system.ts";

/** Distance the pointer must travel with a button held before a frame registered for drag starts one. */
const DRAG_THRESHOLD = 4;

interface Point {
  readonly x: number;
  readonly y: number;
}

interface Press {
  readonly frame: Frame;
  readonly origin: Point;
  dragging: boolean;
}

interface Grab {
  readonly frame: Frame;
  readonly offsetX: number;
  readonly offsetY: number;
}

interface Resize {
  readonly frame: Frame;
  readonly point: AnchorPoint;
  readonly origin: Point;
  readonly width: number;
  readonly height: number;
}

function contains(rect: ScreenRect | null, { x, y }: Point): boolean {
  return rect !== null && x >= rect.left && x < rect.left + rect.width && y >= rect.bottom && y < rect.bottom + rect.height;
}

function topmostFirst(frames: Frame[]): Frame[] {
  const strata = FrameStrataSchema.options;
  return frames.sort(
    (a, b) =>
      strata.indexOf(b.GetFrameStrata()) - strata.indexOf(a.GetFrameStrata()) || b.GetFrameLevel() - a.GetFrameLevel() || b.id - a.id,
  );
}

/**
 * Turns pointer and keyboard input into the frame events the client sends.
 * Positions are in screen UI units with the origin at the bottom-left, the
 * space of `ScreenRect`. A frame is under the pointer when it is visible, the
 * point is inside its hit rectangle and inside every clipping ancestor; the
 * topmost such frame by strata, then level, then creation order, receives
 * mouse events if it is mouse enabled.
 */
export class InputController {
  private readonly system: FrameSystem;
  private pointer: Point | null = null;
  private hovered: Frame | null = null;
  private readonly presses = new Map<string, Press>();
  private grab: Grab | null = null;
  private resize: Resize | null = null;
  private dragged: Slider | null = null;
  private focusedBox: EditBox | null = null;

  constructor(system: FrameSystem) {
    this.system = system;
  }

  get focused(): EditBox | null {
    return this.focusedBox;
  }

  /** The mouse-enabled frame under the pointer, or null. */
  get hoveredFrame(): Frame | null {
    return this.hovered;
  }

  /** The pointer in screen units, at the centre of the screen until it has moved. */
  cursor(): Point {
    return this.pointer ?? { x: this.system.screen.width / 2, y: this.system.screen.height / 2 };
  }

  /** Whether `button` (`"LeftButton"`, `"RightButton"`, ...), or any button when null, is held. */
  isButtonDown(button: string | null): boolean {
    if (button === null) return this.presses.size > 0;
    return [...this.presses.keys()].some((held) => held.toLowerCase() === button.toLowerCase());
  }

  private run(frame: Frame, script: string, args: readonly unknown[]): void {
    this.system.scripts.runScript(frame, script, args);
  }

  private underPointer(point: Point): Frame[] {
    const hit = (frame: Frame): boolean => {
      if (!frame.IsVisible() || !contains(frame.hitRect(), point)) return false;
      for (let ancestor = frame.GetParent(); ancestor !== null; ancestor = ancestor.GetParent()) {
        if (ancestor.DoesClipChildren() && !contains(ancestor.screenRect(), point)) return false;
      }
      return true;
    };
    return topmostFirst(this.system.allFrames().filter(hit));
  }

  /** The topmost mouse-enabled frame at `x`, `y`, or null. */
  hitTest(x: number, y: number): Frame | null {
    return this.underPointer({ x, y }).find((frame) => frame.IsMouseEnabled()) ?? null;
  }

  private updateHover(motion: boolean): void {
    const target = this.pointer === null ? null : this.hitTest(this.pointer.x, this.pointer.y);
    const previous = this.hovered;
    if (target === previous) return;
    this.hovered = target;
    if (previous !== null) {
      if (previous instanceof Button) previous.setHovered(false);
      if (!(previous instanceof Button) || previous.runsMotionScripts()) this.run(previous, "OnLeave", [motion]);
    }
    if (target !== null) {
      if (target instanceof Button) target.setHovered(true);
      if (!(target instanceof Button) || target.runsMotionScripts()) this.run(target, "OnEnter", [motion]);
    }
  }

  /** Runs `OnEnter` and `OnLeave` for frames that moved, showed or hid under a pointer that did not. */
  refreshHover(): void {
    this.updateHover(false);
  }

  private updateGrab(point: Point): void {
    if (this.grab === null) return;
    const { frame, offsetX, offsetY } = this.grab;
    let left = point.x - offsetX;
    let bottom = point.y - offsetY;
    const rect = frame.screenRect();
    if (frame.IsClampedToScreen() && rect !== null) {
      left = Math.min(Math.max(left, 0), this.system.screen.width - rect.width);
      bottom = Math.min(Math.max(bottom, 0), this.system.screen.height - rect.height);
    }
    frame.placeAt(left, bottom);
  }

  private updateResize(point: Point): void {
    if (this.resize === null) return;
    const { frame, point: corner, origin, width, height } = this.resize;
    const scale = frame.GetEffectiveScale();
    const horizontal = corner.includes("RIGHT") ? 1 : corner.includes("LEFT") ? -1 : 0;
    const vertical = corner.includes("TOP") ? 1 : corner.includes("BOTTOM") ? -1 : 0;
    frame.resizeTo(width + (horizontal * (point.x - origin.x)) / scale, height + (vertical * (point.y - origin.y)) / scale);
  }

  private updateDrags(point: Point): void {
    for (const [button, press] of this.presses) {
      if (press.dragging || !press.frame.registersDrag(button)) continue;
      if (Math.hypot(point.x - press.origin.x, point.y - press.origin.y) < DRAG_THRESHOLD) continue;
      press.dragging = true;
      this.run(press.frame, "OnDragStart", [button]);
    }
  }

  /** Moves the pointer, running `OnLeave`, `OnEnter`, `OnDragStart` and the movement of a frame being moved. */
  pointerMove(x: number, y: number): void {
    const point = { x, y };
    this.pointer = point;
    this.updateHover(true);
    this.updateGrab(point);
    this.updateResize(point);
    this.updateDrags(point);
    this.dragged?.dragTo(x, y);
  }

  /**
   * Presses `button` (`"LeftButton"`, `"RightButton"`, ...) at `x`, `y`. The
   * frame under the pointer gets `OnMouseDown`; a button registered for down
   * clicks clicks, an edit box takes the focus, a slider moves its thumb.
   */
  pointerDown(x: number, y: number, button = "LeftButton"): void {
    this.pointerMove(x, y);
    const target = this.hovered;
    if (target === null) return;
    this.presses.set(button, { frame: target, origin: { x, y }, dragging: false });
    if (!(target instanceof Button) || target.registersMouse(button, true)) this.run(target, "OnMouseDown", [button]);
    if (target instanceof Button && target.IsEnabled()) {
      if (target.registersClick(button, true) || target.registersClick(button, false)) target.setPressed(true);
      if (target.registersClick(button, true)) target.Click(button, true);
    } else if (target instanceof EditBox) {
      target.SetFocus();
    } else if (target instanceof Slider && button === "LeftButton") {
      this.dragged = target;
      target.dragTo(x, y);
    }
  }

  /**
   * Releases `button` at `x`, `y`. The frame that got the press gets
   * `OnMouseUp`, then `OnDragStop` if it was dragged; a button registered
   * for up clicks clicks when the release is over it and it was not dragged.
   */
  pointerUp(x: number, y: number, button = "LeftButton"): void {
    this.pointerMove(x, y);
    const press = this.presses.get(button);
    if (press === undefined) return;
    this.presses.delete(button);
    const { frame } = press;
    if (button === "LeftButton") this.dragged = null;
    if (!(frame instanceof Button) || frame.registersMouse(button, false)) this.run(frame, "OnMouseUp", [button]);
    if (press.dragging) this.run(frame, "OnDragStop", []);
    if (!(frame instanceof Button)) return;
    frame.setPressed(false);
    if (!press.dragging && this.hovered === frame && frame.registersClick(button, false)) frame.Click(button, false);
  }

  /** Runs `OnMouseWheel` with `delta` (1 up, -1 down) on the topmost frame under `x`, `y` that has the mouse wheel enabled. */
  wheel(x: number, y: number, delta: number): void {
    this.pointerMove(x, y);
    const target = this.underPointer({ x, y }).find((frame) => frame.IsMouseWheelEnabled());
    if (target !== undefined) this.run(target, "OnMouseWheel", [delta]);
  }

  /** Types `text` into the focused edit box, one character at a time. */
  typeText(text: string): void {
    for (const character of text) this.focusedBox?.typeCharacter(character);
  }

  private keyboardTarget(): Frame | null {
    return topmostFirst(this.system.allFrames().filter((frame) => frame.IsVisible() && frame.IsKeyboardEnabled()))[0] ?? null;
  }

  /** Runs `OnKeyDown` on the focused edit box, which then applies the key, or else on the topmost visible keyboard-enabled frame. */
  keyDown(key: string): void {
    const box = this.focusedBox;
    const target = box ?? this.keyboardTarget();
    if (target !== null) this.run(target, "OnKeyDown", [key]);
    box?.pressKey(key);
  }

  keyUp(key: string): void {
    const target = this.focusedBox ?? this.keyboardTarget();
    if (target !== null) this.run(target, "OnKeyUp", [key]);
  }

  focus(box: EditBox): void {
    const previous = this.focusedBox;
    if (previous === box) return;
    this.focusedBox = box;
    if (previous !== null) this.run(previous, "OnEditFocusLost", []);
    this.run(box, "OnEditFocusGained", []);
  }

  blur(box: EditBox): void {
    if (this.focusedBox !== box) return;
    this.focusedBox = null;
    this.run(box, "OnEditFocusLost", []);
  }

  /** Makes `frame` follow the pointer until `stopMoving`, when it is movable and the pointer has a position. */
  startMoving(frame: Frame): void {
    const rect = frame.screenRect();
    if (!frame.IsMovable() || this.pointer === null || rect === null) return;
    this.grab = { frame, offsetX: this.pointer.x - rect.left, offsetY: this.pointer.y - rect.bottom };
  }

  /** Makes `frame` change size with the pointer from `point` until `stopMoving`, when it is resizable and the pointer has a position. */
  startSizing(frame: Frame, point: AnchorPoint): void {
    if (!frame.IsResizable() || this.pointer === null) return;
    this.resize = { frame, point, origin: this.pointer, width: frame.GetWidth(), height: frame.GetHeight() };
  }

  stopMoving(): void {
    this.grab = null;
    this.resize = null;
  }
}
