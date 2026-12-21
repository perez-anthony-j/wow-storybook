import { checkNumber } from "./args.ts";
import { WidgetError } from "./errors.ts";
import { FRAME_TYPES, Frame } from "./frame.ts";
import { objectTypes, type ObjectTypes } from "./region.ts";

const SCROLL_FRAME_TYPES = objectTypes(FRAME_TYPES, "ScrollFrame");

/**
 * Clips its children and shows one scroll child, placed with its top-left at
 * the scroll frame's top-left moved left by the horizontal scroll and up by
 * the vertical scroll, whatever the child's own anchors say.
 */
export class ScrollFrame extends Frame {
  protected override clipsChildren = true;
  private scrollChild: Frame | null = null;
  private horizontalScroll = 0;
  private verticalScroll = 0;
  private reportedRange: readonly [horizontal: number, vertical: number] = [0, 0];

  protected override objectTypes(): ObjectTypes {
    return SCROLL_FRAME_TYPES;
  }

  SetScrollChild(child: unknown): void {
    const frame = this.system.resolveFrame(child);
    if (frame === null) throw new WidgetError(`Usage: ${this.label()}:SetScrollChild(child)`);
    frame.setScrollOwner(this);
    if (this.scrollChild !== frame) this.scrollChild?.setScrollOwner(null);
    if (frame.GetParent() !== this) frame.SetParent(this);
    this.scrollChild = frame;
    this.system.invalidate();
  }

  GetScrollChild(): Frame | null {
    return this.scrollChild;
  }

  SetHorizontalScroll(offset: unknown): void {
    const next = checkNumber(offset, `Usage: ${this.label()}:SetHorizontalScroll(offset)`);
    const changed = next !== this.horizontalScroll;
    this.horizontalScroll = next;
    this.system.invalidate();
    if (changed) this.system.scripts.runScript(this, "OnHorizontalScroll", [next]);
  }

  GetHorizontalScroll(): number {
    return this.horizontalScroll;
  }

  SetVerticalScroll(offset: unknown): void {
    const next = checkNumber(offset, `Usage: ${this.label()}:SetVerticalScroll(offset)`);
    const changed = next !== this.verticalScroll;
    this.verticalScroll = next;
    this.system.invalidate();
    if (changed) this.system.scripts.runScript(this, "OnVerticalScroll", [next]);
  }

  GetVerticalScroll(): number {
    return this.verticalScroll;
  }

  private scrollRange(axis: "width" | "height"): number {
    const frame = this.screenRect();
    const child = this.scrollChild?.screenRect() ?? null;
    if (frame === null || child === null) return 0;
    return Math.max(0, (child[axis] - frame[axis]) / this.GetEffectiveScale());
  }

  GetHorizontalScrollRange(): number {
    return this.scrollRange("width");
  }

  GetVerticalScrollRange(): number {
    return this.scrollRange("height");
  }

  /** Re-lays out the scroll child and runs `OnScrollRangeChanged` when either range differs from the last one reported. */
  UpdateScrollChildRect(): void {
    this.system.invalidate();
    this.refreshScrollRange();
  }

  /** Runs `OnScrollRangeChanged` when either range differs from the last one reported; the clock calls it every frame. */
  refreshScrollRange(): void {
    const range = [this.GetHorizontalScrollRange(), this.GetVerticalScrollRange()] as const;
    if (range[0] === this.reportedRange[0] && range[1] === this.reportedRange[1]) return;
    this.reportedRange = range;
    this.system.scripts.runScript(this, "OnScrollRangeChanged", [...range]);
  }

  /** Screen position of the scroll child's top-left corner, for a child at effective scale `scale`. */
  scrollChildOrigin(scale: number): [left: number, top: number] | null {
    const frame = this.screenRect();
    if (frame === null) return null;
    return [frame.left - this.horizontalScroll * scale, frame.bottom + frame.height + this.verticalScroll * scale];
  }
}
