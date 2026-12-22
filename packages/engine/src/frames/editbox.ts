import { checkNumber, luaTruthy, optionalNumber, type ColorResult } from "./args.ts";
import { WidgetError } from "./errors.ts";
import { FontProperties } from "./font.ts";
import type { Font } from "./fontobject.ts";
import { FRAME_TYPES, Frame } from "./frame.ts";
import { FontString, Texture, objectTypes, type ObjectTypes, type ScreenRect } from "./region.ts";
import type { FrameSystem } from "./system.ts";

const EDIT_BOX_TYPES = objectTypes(FRAME_TYPES, "EditBox");
const ARROW_KEYS = new Set(["LEFT", "RIGHT", "UP", "DOWN"]);
const CURSOR_WIDTH = 2;

class EditBoxText extends FontString {
  protected override readonly style: FontProperties;

  constructor(system: FrameSystem, box: EditBox, style: FontProperties) {
    super(system, null, box, "OVERLAY", 0);
    this.style = style;
  }

  display(text: string): void {
    this.text = text;
    this.system.invalidate();
  }
}

/**
 * A text field. Its first two regions are built in: the FontString that
 * shows its text, inset from the box by the text insets, and the cursor, a
 * hidden Texture as tall as the font, without a rectangle while the box is
 * not visible. The cursor and the highlighted range count characters, not
 * bytes. `SetText` and `Insert` run `OnTextChanged` with `userInput` false,
 * typing and the editing keys with it true. A cursor move runs
 * `OnCursorChanged` with the cursor's offset from the top-left of the text,
 * found without word wrap, a width of 0 and the font height.
 */
export class EditBox extends Frame {
  protected override mouseEnabled = true;
  protected override mouseMotionEnabled = true;
  private text = "";
  private cursor = 0;
  private selection: readonly [start: number, end: number] | null = null;
  private maxLetters = 0;
  private numeric = false;
  private multiLine = false;
  private autoFocus = true;
  private historyLines = 0;
  private password = false;
  private indentedWordWrap = false;
  private insets: readonly [left: number, right: number, top: number, bottom: number] = [0, 0, 0, 0];
  private readonly style = new FontProperties("LEFT");
  private readonly display: EditBoxText;

  constructor(system: FrameSystem, name: string | null, parent: Frame | null) {
    super(system, name, parent);
    this.display = new EditBoxText(system, this, this.style);
    this.display.SetWordWrap(false);
    this.placeText();
    const cursor = new Texture(system, null, this, "OVERLAY", 0);
    cursor.Hide();
    cursor.placeWith(this.display, () => this.cursorRect());
  }

  private placeText(): void {
    const [left, right, top, bottom] = this.insets;
    this.display.ClearAllPoints();
    this.display.SetPoint("TOPLEFT", this, "TOPLEFT", left, -top);
    this.display.SetPoint("BOTTOMRIGHT", this, "BOTTOMRIGHT", -right, bottom);
  }

  private cursorOffset(): [x: number, y: number, height: number] {
    const lines = [...this.text].slice(0, this.cursor).join("").split("\n");
    const font = this.style.font();
    const height = font?.height ?? 0;
    const x = font === null ? 0 : this.system.measurer.measureWidth(lines.at(-1) ?? "", font);
    return [x, (1 - lines.length) * height, height];
  }

  private cursorRect(): ScreenRect | null {
    const rect = this.display.screenRect();
    if (rect === null || !this.IsVisible()) return null;
    const scale = this.GetEffectiveScale();
    const [x, y, height] = this.cursorOffset();
    const top = this.multiLine ? rect.bottom + rect.height + y * scale : rect.bottom + (rect.height + height * scale) / 2;
    return { left: rect.left + x * scale, bottom: top - height * scale, width: CURSOR_WIDTH * scale, height: height * scale };
  }

  private shownText(): string {
    return this.password ? "*".repeat(this.length()) : this.text;
  }

  protected override objectTypes(): ObjectTypes {
    return EDIT_BOX_TYPES;
  }

  private length(): number {
    return [...this.text].length;
  }

  private selectionRange(): readonly [start: number, end: number] {
    return this.selection ?? [this.cursor, this.cursor];
  }

  private replace(start: number, end: number, insert: string): void {
    const characters = [...this.text];
    const room = this.maxLetters > 0 ? this.maxLetters - (characters.length - (end - start)) : Infinity;
    const added = [...insert].slice(0, room);
    characters.splice(start, end - start, ...added);
    this.text = characters.join("");
    this.display.display(this.shownText());
    this.selection = null;
    this.moveCursor(start + added.length);
  }

  private moveCursor(position: number): void {
    if (position === this.cursor) return;
    this.cursor = position;
    this.system.invalidate();
    const [x, y, height] = this.cursorOffset();
    this.system.scripts.runScript(this, "OnCursorChanged", [x, y, 0, height]);
  }

  private edit(start: number, end: number, insert: string, userInput: boolean): void {
    const before = this.text;
    this.replace(start, end, insert);
    if (this.text !== before) this.system.scripts.runScript(this, "OnTextChanged", [userInput]);
  }

  SetText(text: unknown): void {
    if (typeof text !== "string" && typeof text !== "number") throw new WidgetError(`Usage: ${this.label()}:SetText("text")`);
    this.replace(0, this.length(), String(text));
    this.system.scripts.runScript(this, "OnTextChanged", [false]);
    this.system.scripts.runScript(this, "OnTextSet", []);
  }

  GetText(): string {
    return this.text;
  }

  GetNumLetters(): number {
    return this.length();
  }

  /** Inserts at the cursor, replacing the highlighted range. */
  Insert(text: unknown): void {
    if (typeof text !== "string") throw new WidgetError(`Usage: ${this.label()}:Insert("text")`);
    const [start, end] = this.selectionRange();
    this.edit(start, end, text, false);
  }

  SetCursorPosition(position: unknown): void {
    this.selection = null;
    this.moveCursor(Math.min(this.length(), Math.max(0, Math.trunc(checkNumber(position, `Usage: ${this.label()}:SetCursorPosition(position)`)))));
  }

  GetCursorPosition(): number {
    return this.cursor;
  }

  /** Highlights from `start` to `end`, the whole text by default; a negative `end` means the end of the text. */
  HighlightText(start?: unknown, end?: unknown): void {
    const usage = `Usage: ${this.label()}:HighlightText([start [, end]])`;
    const length = this.length();
    const from = Math.min(length, Math.max(0, Math.trunc(optionalNumber(start, 0, usage))));
    const to = Math.trunc(optionalNumber(end, -1, usage));
    this.selection = to < 0 ? [from, length] : [from, Math.min(length, to)];
    if (this.selection[0] >= this.selection[1]) this.selection = null;
  }

  SetFocus(): void {
    if (this.IsVisible()) this.system.input.focus(this);
  }

  ClearFocus(): void {
    this.system.input.blur(this);
  }

  HasFocus(): boolean {
    return this.system.input.focused === this;
  }

  SetAutoFocus(autoFocus: unknown): void {
    this.autoFocus = luaTruthy(autoFocus);
  }

  IsAutoFocus(): boolean {
    return this.autoFocus;
  }

  /** Called when the box becomes visible or hidden: an auto-focus box takes the focus when shown, and a hidden box gives it up. */
  visibilityChanged(visible: boolean): void {
    if (visible && this.autoFocus) this.SetFocus();
    else if (!visible) this.ClearFocus();
  }

  SetMaxLetters(maxLetters: unknown): void {
    this.maxLetters = Math.max(0, Math.trunc(checkNumber(maxLetters, `Usage: ${this.label()}:SetMaxLetters(maxLetters)`)));
    if (this.maxLetters > 0 && this.length() > this.maxLetters) this.replace(0, this.length(), this.text);
  }

  GetMaxLetters(): number {
    return this.maxLetters;
  }

  SetNumeric(numeric: unknown): void {
    this.numeric = luaTruthy(numeric);
  }

  IsNumeric(): boolean {
    return this.numeric;
  }

  GetNumber(): number {
    const number = Number(this.text);
    return this.text.trim() === "" || Number.isNaN(number) ? 0 : number;
  }

  SetNumber(number: unknown): void {
    this.SetText(checkNumber(number, `Usage: ${this.label()}:SetNumber(number)`));
  }

  SetHistoryLines(lines: unknown): void {
    this.historyLines = Math.max(0, Math.trunc(checkNumber(lines, `Usage: ${this.label()}:SetHistoryLines(numHistoryLines)`)));
  }

  GetHistoryLines(): number {
    return this.historyLines;
  }

  /** A password box shows one `*` for each character of its text. */
  SetPassword(password: unknown): void {
    this.password = luaTruthy(password);
    this.display.display(this.shownText());
  }

  IsPassword(): boolean {
    return this.password;
  }

  SetIndentedWordWrap(indented: unknown): void {
    this.indentedWordWrap = luaTruthy(indented);
  }

  GetIndentedWordWrap(): boolean {
    return this.indentedWordWrap;
  }

  SetMultiLine(multiLine: unknown): void {
    this.multiLine = luaTruthy(multiLine);
    this.display.SetWordWrap(this.multiLine);
    this.style.setJustifyV(this.label(), this.multiLine ? "TOP" : "MIDDLE");
  }

  IsMultiLine(): boolean {
    return this.multiLine;
  }

  SetTextInsets(left: unknown, right: unknown, top: unknown, bottom: unknown): void {
    const usage = `Usage: ${this.label()}:SetTextInsets(left, right, top, bottom)`;
    this.insets = [checkNumber(left, usage), checkNumber(right, usage), checkNumber(top, usage), checkNumber(bottom, usage)];
    this.placeText();
  }

  GetTextInsets(): [left: number, right: number, top: number, bottom: number] {
    return [...this.insets];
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

  /** Follows `font`, a font object or its global name, for whatever this box does not set itself. */
  SetFontObject(font: unknown): void {
    this.style.setObject(this.system.resolveOptionalFont(font, `Usage: ${this.label()}:SetFontObject(fontObject)`));
    this.system.invalidate();
  }

  GetFontObject(): Font | null {
    return this.style.object;
  }

  SetTextColor(...args: unknown[]): void {
    this.style.setColor(this.label(), args);
  }

  GetTextColor(): ColorResult {
    return this.style.colorResult();
  }

  SetJustifyH(justify: unknown): void {
    this.style.setJustifyH(this.label(), justify);
  }

  GetJustifyH(): string {
    return this.style.justifyH();
  }

  /**
   * Types one character at the cursor, replacing the highlighted range, then
   * runs `OnChar`; a character the box does not accept is dropped without
   * `OnChar`. A space runs `OnSpacePressed` first, accepted or not.
   */
  typeCharacter(character: string): void {
    if (character === " ") this.system.scripts.runScript(this, "OnSpacePressed", []);
    if (this.numeric && !/^[0-9]$/.test(character)) return;
    if (!this.multiLine && character === "\n") return;
    const [start, end] = this.selectionRange();
    const before = this.text;
    this.edit(start, end, character, true);
    if (this.text !== before) this.system.scripts.runScript(this, "OnChar", [character]);
  }

  /** Applies the editing key named `key` (`"BACKSPACE"`, `"LEFT"`, `"ENTER"` and so on). */
  pressKey(key: string): void {
    const name = key.toUpperCase();
    const [start, end] = this.selectionRange();
    if (name === "ENTER") {
      if (this.multiLine) this.typeCharacter("\n");
      else this.system.scripts.runScript(this, "OnEnterPressed", []);
    } else if (name === "ESCAPE") this.system.scripts.runScript(this, "OnEscapePressed", []);
    else if (name === "TAB") this.system.scripts.runScript(this, "OnTabPressed", []);
    else if (name === "BACKSPACE") {
      if (start < end) this.edit(start, end, "", true);
      else if (start > 0) this.edit(start - 1, start, "", true);
    } else if (name === "DELETE") {
      if (start < end) this.edit(start, end, "", true);
      else if (start < this.length()) this.edit(start, start + 1, "", true);
    } else if (name === "HOME") this.SetCursorPosition(0);
    else if (name === "END") this.SetCursorPosition(this.length());
    else if (ARROW_KEYS.has(name)) {
      if (name === "LEFT") this.SetCursorPosition(start < end ? start : start - 1);
      else if (name === "RIGHT") this.SetCursorPosition(start < end ? end : start + 1);
      this.system.scripts.runScript(this, "OnArrowPressed", [name]);
    }
  }
}
