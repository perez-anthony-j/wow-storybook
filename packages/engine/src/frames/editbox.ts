import type { Color, FrameNode } from "@wow-storybook/contracts";
import { checkEnum, checkNumber, luaTruthy, optionalNumber, optionalString } from "./args.ts";
import { WidgetError } from "./errors.ts";
import { FRAME_TYPES, Frame } from "./frame.ts";
import { JUSTIFY_H, objectTypes, type ColorResult, type ObjectTypes } from "./region.ts";
import { layoutText, type FontSpec } from "./text.ts";

const EDIT_BOX_TYPES = objectTypes(FRAME_TYPES, "EditBox");
const ARROW_KEYS = new Set(["LEFT", "RIGHT", "UP", "DOWN"]);

/**
 * A text field. The cursor and the highlighted range count characters, not
 * bytes. `SetText` and `Insert` run `OnTextChanged` with `userInput` false,
 * typing and the editing keys with it true. A cursor move runs
 * `OnCursorChanged` with the cursor's offset from the top-left of the text,
 * found without word wrap, a width of 0 and the font height.
 */
export class EditBox extends Frame {
  protected override mouseEnabled = true;
  private text = "";
  private cursor = 0;
  private selection: readonly [start: number, end: number] | null = null;
  private maxLetters = 0;
  private numeric = false;
  private multiLine = false;
  private autoFocus = true;
  private insets: readonly [left: number, right: number, top: number, bottom: number] = [0, 0, 0, 0];
  private font: FontSpec | null = null;
  private textColor: Color = { r: 1, g: 1, b: 1, a: 1 };
  private justifyH: (typeof JUSTIFY_H)[number] = "LEFT";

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
    this.selection = null;
    this.moveCursor(start + added.length);
  }

  private moveCursor(position: number): void {
    if (position === this.cursor) return;
    this.cursor = position;
    const lines = [...this.text].slice(0, position).join("").split("\n");
    const height = this.font?.height ?? 0;
    const x = this.font === null ? 0 : this.system.measurer.measureWidth(lines.at(-1) ?? "", this.font);
    this.system.scripts.runScript(this, "OnCursorChanged", [x, (1 - lines.length) * height, 0, height]);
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

  SetMultiLine(multiLine: unknown): void {
    this.multiLine = luaTruthy(multiLine);
  }

  IsMultiLine(): boolean {
    return this.multiLine;
  }

  SetTextInsets(left: unknown, right: unknown, top: unknown, bottom: unknown): void {
    const usage = `Usage: ${this.label()}:SetTextInsets(left, right, top, bottom)`;
    this.insets = [checkNumber(left, usage), checkNumber(right, usage), checkNumber(top, usage), checkNumber(bottom, usage)];
    this.system.invalidate();
  }

  GetTextInsets(): [left: number, right: number, top: number, bottom: number] {
    return [...this.insets];
  }

  SetFont(path: unknown, height: unknown, flags?: unknown): boolean {
    const usage = `Usage: ${this.label()}:SetFont(font, height, flags)`;
    if (typeof path !== "string") throw new WidgetError(usage);
    this.font = { path, height: checkNumber(height, usage), flags: optionalString(flags, usage) ?? "" };
    this.system.invalidate();
    return true;
  }

  GetFont(): [path: string, height: number, flags: string] | null {
    return this.font === null ? null : [this.font.path, this.font.height, this.font.flags];
  }

  SetTextColor(...args: unknown[]): void {
    const usage = `Usage: ${this.label()}:SetTextColor(r, g, b [, a])`;
    this.textColor = { r: checkNumber(args[0], usage), g: checkNumber(args[1], usage), b: checkNumber(args[2], usage), a: optionalNumber(args[3], 1, usage) };
  }

  GetTextColor(): ColorResult {
    return [this.textColor.r, this.textColor.g, this.textColor.b, this.textColor.a];
  }

  SetJustifyH(justify: unknown): void {
    this.justifyH = checkEnum(justify, JUSTIFY_H, `Usage: ${this.label()}:SetJustifyH(justifyH)`);
  }

  GetJustifyH(): string {
    return this.justifyH;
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

  override snapshotNode(): FrameNode {
    const scale = this.GetEffectiveScale();
    const rect = this.screenRect();
    const [left, right] = this.insets;
    const layout =
      this.font === null
        ? null
        : layoutText(this.system.measurer, this.text, this.font, {
            maxWidth: this.multiLine && rect !== null ? rect.width / scale - left - right : null,
            wordWrap: this.multiLine,
            maxLines: 0,
            spacing: 0,
          });
    return {
      ...super.snapshotNode(),
      text: this.text,
      textColor: { ...this.textColor },
      font: this.font?.path ?? null,
      fontHeight: this.font?.height ?? null,
      fontFlags: this.font?.flags ?? null,
      stringWidth: layout === null ? null : layout.width * scale,
      stringHeight: layout === null ? null : layout.height * scale,
      justifyH: this.justifyH,
      justifyV: this.multiLine ? "TOP" : "MIDDLE",
    };
  }
}
