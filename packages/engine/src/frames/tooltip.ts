import type { AnchorPoint } from "@wow-storybook/contracts";
import { checkNumber, optionalNumber } from "./args.ts";
import { WidgetError } from "./errors.ts";
import { FRAME_TYPES, Frame } from "./frame.ts";
import { objectTypes, type FontString, type ObjectTypes } from "./region.ts";

const GAME_TOOLTIP_TYPES = objectTypes(FRAME_TYPES, "GameTooltip");

const EDGE_PADDING = 10;
const LINE_GAP = 2;
const COLUMN_GAP = 40;
const NORMAL_COLOR = [1, 0.82, 0] as const;

const OWNER_ANCHORS: ReadonlyMap<string, readonly [point: AnchorPoint, ownerPoint: AnchorPoint]> = new Map([
  ["ANCHOR_TOP", ["BOTTOM", "TOP"]],
  ["ANCHOR_RIGHT", ["BOTTOMLEFT", "TOPRIGHT"]],
  ["ANCHOR_BOTTOM", ["TOP", "BOTTOM"]],
  ["ANCHOR_LEFT", ["BOTTOMRIGHT", "TOPLEFT"]],
  ["ANCHOR_TOPRIGHT", ["BOTTOMRIGHT", "TOPRIGHT"]],
  ["ANCHOR_BOTTOMRIGHT", ["TOPLEFT", "BOTTOMRIGHT"]],
  ["ANCHOR_TOPLEFT", ["BOTTOMLEFT", "TOPLEFT"]],
  ["ANCHOR_BOTTOMLEFT", ["TOPRIGHT", "BOTTOMLEFT"]],
]);

interface Line {
  readonly left: FontString;
  readonly right: FontString;
}

/**
 * A tooltip: a frame on the dark background with lines of text, each a left
 * and a right FontString named `<name>TextLeft<n>` and `<name>TextRight<n>`
 * when the tooltip is named. `Show` lays the lines out and sizes the tooltip
 * to them. `SetOwner` anchors the tooltip to its owner, and `Hide` clears the
 * lines and forgets the owner. Every clearing of the lines runs
 * `OnTooltipCleared`. The setters that fill the tooltip from game data
 * (`SetItemByID`, `SetUnit` and the like) only clear it, since there is no
 * game data. The first line uses the font object `GameTooltipHeaderText` and
 * the others `GameTooltipText`, when those exist.
 */
export class GameTooltip extends Frame {
  private owner: Frame | null = null;
  private anchorType: string | null = null;
  private anchorOffset: readonly [x: number, y: number] = [0, 0];
  private readonly lines: Line[] = [];
  private lineCount = 0;
  private minimumWidth = 0;
  private minimumWidthForced = false;
  private padding: readonly [right: number, bottom: number, left: number, top: number] = [0, 0, 0, 0];

  constructor(...args: ConstructorParameters<typeof Frame>) {
    super(...args);
    const background = this.CreateTexture(undefined, "BACKGROUND");
    background.SetAllPoints();
    background.SetColorTexture(0.05, 0.05, 0.08, 0.92);
    this.SetFrameStrata("TOOLTIP");
    super.Hide();
  }

  protected override objectTypes(): ObjectTypes {
    return GAME_TOOLTIP_TYPES;
  }

  /** Clears and hides the tooltip, then anchors it to `owner` by `anchor` (`"ANCHOR_TOPRIGHT"` by default); it stays hidden until `Show`. */
  SetOwner(owner: unknown, anchor?: unknown, x?: unknown, y?: unknown): void {
    const frame = this.system.resolveFrame(owner);
    if (frame === null) throw new WidgetError(`Usage: ${this.label()}:SetOwner(ownerFrame [, "anchor", x, y])`);
    this.Hide();
    this.owner = frame;
    this.SetAnchorType(anchor ?? "ANCHOR_TOPRIGHT", x, y);
  }

  GetOwner(): Frame | null {
    return this.owner;
  }

  IsOwned(frame: unknown): boolean {
    return this.owner !== null && this.owner === frame;
  }

  /**
   * Places the tooltip by `anchor`: one of the `ANCHOR_<side>` names, which
   * put it beside the owner; `ANCHOR_CURSOR`, which puts its bottom left
   * corner at the pointer; `ANCHOR_NONE`, which removes its points; or
   * `ANCHOR_PRESERVE`, which keeps them.
   */
  SetAnchorType(anchor: unknown, x?: unknown, y?: unknown): void {
    const usage = `Usage: ${this.label()}:SetAnchorType("anchor" [, x, y])`;
    if (typeof anchor !== "string") throw new WidgetError(usage);
    const offset: readonly [number, number] = [optionalNumber(x, 0, usage), optionalNumber(y, 0, usage)];
    this.anchorType = anchor;
    this.anchorOffset = offset;
    const points = OWNER_ANCHORS.get(anchor);
    if (points !== undefined) {
      this.ClearAllPoints();
      this.SetPoint(points[0], this.owner, points[1], offset[0], offset[1]);
    } else if (anchor === "ANCHOR_CURSOR") {
      const cursor = this.system.input.cursor();
      this.placeAt(cursor.x, cursor.y);
    } else if (anchor === "ANCHOR_NONE") {
      this.ClearAllPoints();
    }
  }

  GetAnchorType(): [anchor: string | null, x: number, y: number] {
    return [this.anchorType, ...this.anchorOffset];
  }

  override Hide(): void {
    super.Hide();
    this.owner = null;
    this.ClearLines();
  }

  FadeOut(): void {
    this.Hide();
  }

  ClearLines(): void {
    for (const { left, right } of this.lines.slice(0, this.lineCount)) {
      left.Hide();
      right.Hide();
    }
    this.lineCount = 0;
    this.system.scripts.runScript(this, "OnTooltipCleared", []);
  }

  NumLines(): number {
    return this.lineCount;
  }

  private createLine(index: number): Line {
    const name = this.GetName();
    const font = this.system.findFont(index === 0 ? "GameTooltipHeaderText" : "GameTooltipText") ?? this.system.defaultFont;
    const left = this.CreateFontString(name === null ? undefined : `${name}TextLeft${index + 1}`, "ARTWORK");
    const right = this.CreateFontString(name === null ? undefined : `${name}TextRight${index + 1}`, "ARTWORK");
    for (const text of [left, right]) text.SetFontObject(font);
    left.SetJustifyH("LEFT");
    right.SetJustifyH("RIGHT");
    const line = { left, right };
    this.lines.push(line);
    return line;
  }

  /** Adds a line with `leftText` at the left and `rightText` at the right, in the colours given or the normal text colour. */
  AddDoubleLine(leftText?: unknown, rightText?: unknown, ...colors: unknown[]): void {
    const { left, right } = this.lines[this.lineCount] ?? this.createLine(this.lineCount);
    const [leftR, leftG, leftB, rightR, rightG, rightB] = colors;
    left.SetText(leftText);
    left.SetTextColor(leftR ?? NORMAL_COLOR[0], leftG ?? NORMAL_COLOR[1], leftB ?? NORMAL_COLOR[2]);
    left.Show();
    right.SetText(rightText ?? "");
    right.SetTextColor(rightR ?? NORMAL_COLOR[0], rightG ?? NORMAL_COLOR[1], rightB ?? NORMAL_COLOR[2]);
    right.SetShown(rightText !== undefined && rightText !== null);
    this.lineCount += 1;
  }

  AddLine(text?: unknown, r?: unknown, g?: unknown, b?: unknown): void {
    this.AddDoubleLine(text, null, r, g, b);
  }

  /** Replaces the lines with one line. */
  SetText(text?: unknown, r?: unknown, g?: unknown, b?: unknown): void {
    this.ClearLines();
    this.AddLine(text, r, g, b);
  }

  SetMinimumWidth(width: unknown, force?: unknown): void {
    this.minimumWidth = checkNumber(width, `Usage: ${this.label()}:SetMinimumWidth(width [, force])`);
    this.minimumWidthForced = force === true;
  }

  GetMinimumWidth(): [width: number, forced: boolean] {
    return [this.minimumWidth, this.minimumWidthForced];
  }

  SetPadding(right: unknown, bottom?: unknown, left?: unknown, top?: unknown): void {
    const usage = `Usage: ${this.label()}:SetPadding(right [, bottom, left, top])`;
    this.padding = [checkNumber(right, usage), optionalNumber(bottom, 0, usage), optionalNumber(left, 0, usage), optionalNumber(top, 0, usage)];
  }

  GetPadding(): [right: number, bottom: number, left: number, top: number] {
    return [...this.padding];
  }

  SetHyperlink(): void {
    this.ClearLines();
  }

  SetItemByID(): void {
    this.ClearLines();
  }

  SetSpellByID(): void {
    this.ClearLines();
  }

  SetUnit(): void {
    this.ClearLines();
  }

  SetBagItem(): void {
    this.ClearLines();
  }

  SetInventoryItem(): void {
    this.ClearLines();
  }

  /** Stacks the lines from the top and sizes the tooltip to them, to the minimum width at least, before showing it. */
  override Show(): void {
    let width = this.minimumWidth - 2 * EDGE_PADDING;
    let offset = EDGE_PADDING;
    for (const { left, right } of this.lines.slice(0, this.lineCount)) {
      left.ClearAllPoints();
      left.SetPoint("TOPLEFT", this, "TOPLEFT", EDGE_PADDING, -offset);
      right.ClearAllPoints();
      right.SetPoint("TOPRIGHT", this, "TOPRIGHT", -EDGE_PADDING, -offset);
      width = Math.max(width, left.GetStringWidth() + (right.IsShown() ? right.GetStringWidth() + COLUMN_GAP : 0));
      offset += left.GetStringHeight() + LINE_GAP;
    }
    const [padRight, padBottom, padLeft, padTop] = this.padding;
    this.SetSize(width + 2 * EDGE_PADDING + padRight + padLeft, offset - LINE_GAP + EDGE_PADDING + padBottom + padTop);
    super.Show();
  }
}
