import type { DrawLayer } from "@wow-storybook/contracts";
import { checkEnum, checkNumber, luaTruthy, optionalString } from "./args.ts";
import { WidgetError } from "./errors.ts";
import { FRAME_TYPES, Frame } from "./frame.ts";
import type { Font } from "./fontobject.ts";
import { FontString, Texture, objectTypes, type ObjectTypes } from "./region.ts";

const BUTTON_TYPES = objectTypes(FRAME_TYPES, "Button");
const CHECK_BUTTON_TYPES = objectTypes(BUTTON_TYPES, "CheckButton");

const BUTTON_STATES = ["NORMAL", "PUSHED"] as const;
const CLICK_REGISTRATION = /^(any|leftbutton|rightbutton|middlebutton|button4|button5)(up|down)$/;

type TextureSlot = "normal" | "pushed" | "highlight" | "disabled";
type FontSlot = "normal" | "highlight" | "disabled";

/**
 * A clickable frame. Its text lives in a FontString that is created, with the
 * system's default font object and centred on the button, by the first
 * `SetText`, or supplied with `SetFontString`. Of the normal, pushed and
 * disabled textures only the one for the current state is shown, falling back
 * to the normal one; the highlight texture is shown while the mouse is over an
 * enabled button or the highlight is locked. The text follows the font object
 * of the state the same way: the disabled one while disabled, the highlight
 * one while the highlight shows, else the normal one, and a state without a
 * font object uses the normal one. A button given no font objects leaves its
 * text's font alone.
 */
export class Button extends Frame {
  protected override mouseEnabled = true;
  protected override mouseMotionEnabled = true;
  protected enabled = true;
  private fontString: FontString | null = null;
  private readonly textures: Record<TextureSlot, Texture | null> = { normal: null, pushed: null, highlight: null, disabled: null };
  private readonly fontObjects: Record<FontSlot, Font | null> = { normal: null, highlight: null, disabled: null };
  private state: (typeof BUTTON_STATES)[number] = "NORMAL";
  private stateLocked = false;
  private highlightLocked = false;
  private hovered = false;
  private motionScriptsWhileDisabled = false;
  private pushedTextOffset: readonly [x: number, y: number] = [0, 0];
  private clicks: ReadonlySet<string> = new Set(["leftbuttonup"]);
  private mouseTransitions: ReadonlySet<string> | null = null;

  protected override objectTypes(): ObjectTypes {
    return BUTTON_TYPES;
  }

  private centred(fontString: FontString): FontString {
    if (fontString.GetNumPoints() === 0) fontString.SetPoint("CENTER");
    return fontString;
  }

  SetText(text: unknown): void {
    if (this.fontString === null) {
      const created = this.CreateFontString(undefined, "OVERLAY");
      created.SetFontObject(this.system.defaultFont);
      this.fontString = this.centred(created);
      this.refreshFont();
    }
    this.fontString.SetText(text);
  }

  GetText(): string {
    return this.fontString?.GetText() ?? "";
  }

  GetFontString(): FontString | null {
    return this.fontString;
  }

  GetTextWidth(): number {
    return this.fontString?.GetStringWidth() ?? 0;
  }

  GetTextHeight(): number {
    return this.fontString?.GetStringHeight() ?? 0;
  }

  /** How far the text moves while the button is pushed. */
  SetPushedTextOffset(x: unknown, y: unknown): void {
    const usage = `Usage: ${this.label()}:SetPushedTextOffset(x, y)`;
    this.pushedTextOffset = [checkNumber(x, usage), checkNumber(y, usage)];
    this.refreshVisuals();
  }

  GetPushedTextOffset(): [x: number, y: number] {
    return [...this.pushedTextOffset];
  }

  SetFontString(fontString: unknown): void {
    if (!(fontString instanceof FontString)) throw new WidgetError(`Usage: ${this.label()}:SetFontString(fontString)`);
    if (fontString.GetParent() !== this) fontString.SetParent(this);
    this.fontString = this.centred(fontString);
    this.refreshFont();
  }

  /** Shows `value` as the texture of a button state: a path, a file id, or a texture, which is adopted and stretched over the button unless it has points. */
  protected adoptTexture(current: Texture | null, value: unknown, layer: DrawLayer): Texture {
    if (value instanceof Texture) {
      if (current !== null && current !== value) current.Hide();
      if (value.GetParent() !== this) value.SetParent(this);
      if (value.GetNumPoints() === 0) value.SetAllPoints();
      return value;
    }
    const texture = current ?? this.CreateTexture(undefined, layer);
    if (current === null) texture.SetAllPoints();
    texture.SetTexture(value);
    return texture;
  }

  private slotLayer(slot: TextureSlot): DrawLayer {
    return slot === "highlight" ? "HIGHLIGHT" : "ARTWORK";
  }

  private setSlotTexture(slot: TextureSlot, value: unknown): void {
    this.textures[slot] = this.adoptTexture(this.textures[slot], value, this.slotLayer(slot));
    this.refreshVisuals();
  }

  /** Shows the atlas as the texture of a button state, creating the texture stretched over the button when there is none. */
  private setSlotAtlas(slot: TextureSlot, method: string, atlas: unknown, useAtlasSize: unknown): void {
    if (typeof atlas !== "string") throw new WidgetError(`Usage: ${this.label()}:${method}(atlas [, useAtlasSize])`);
    let texture = this.textures[slot];
    if (texture === null) {
      texture = this.CreateTexture(undefined, this.slotLayer(slot));
      texture.SetAllPoints();
      this.textures[slot] = texture;
    }
    texture.SetAtlas(atlas, useAtlasSize);
    this.refreshVisuals();
  }

  /** Hides the texture of a button state and forgets it. */
  private clearSlot(slot: TextureSlot): void {
    this.textures[slot]?.Hide();
    this.textures[slot] = null;
    this.refreshVisuals();
  }

  SetNormalAtlas(atlas: unknown, useAtlasSize?: unknown): void {
    this.setSlotAtlas("normal", "SetNormalAtlas", atlas, useAtlasSize);
  }

  SetPushedAtlas(atlas: unknown, useAtlasSize?: unknown): void {
    this.setSlotAtlas("pushed", "SetPushedAtlas", atlas, useAtlasSize);
  }

  SetHighlightAtlas(atlas: unknown, useAtlasSize?: unknown): void {
    this.setSlotAtlas("highlight", "SetHighlightAtlas", atlas, useAtlasSize);
  }

  SetDisabledAtlas(atlas: unknown, useAtlasSize?: unknown): void {
    this.setSlotAtlas("disabled", "SetDisabledAtlas", atlas, useAtlasSize);
  }

  ClearNormalTexture(): void {
    this.clearSlot("normal");
  }

  ClearPushedTexture(): void {
    this.clearSlot("pushed");
  }

  ClearHighlightTexture(): void {
    this.clearSlot("highlight");
  }

  ClearDisabledTexture(): void {
    this.clearSlot("disabled");
  }

  SetNormalTexture(value: unknown): void {
    this.setSlotTexture("normal", value);
  }

  GetNormalTexture(): Texture | null {
    return this.textures.normal;
  }

  SetPushedTexture(value: unknown): void {
    this.setSlotTexture("pushed", value);
  }

  GetPushedTexture(): Texture | null {
    return this.textures.pushed;
  }

  SetHighlightTexture(value: unknown): void {
    this.setSlotTexture("highlight", value);
  }

  GetHighlightTexture(): Texture | null {
    return this.textures.highlight;
  }

  SetDisabledTexture(value: unknown): void {
    this.setSlotTexture("disabled", value);
  }

  GetDisabledTexture(): Texture | null {
    return this.textures.disabled;
  }

  private setSlotFont(slot: FontSlot, method: string, font: unknown): void {
    this.fontObjects[slot] = this.system.resolveOptionalFont(font, `Usage: ${this.label()}:${method}(fontObject)`);
    this.refreshFont();
  }

  SetNormalFontObject(font: unknown): void {
    this.setSlotFont("normal", "SetNormalFontObject", font);
  }

  GetNormalFontObject(): Font | null {
    return this.fontObjects.normal;
  }

  SetHighlightFontObject(font: unknown): void {
    this.setSlotFont("highlight", "SetHighlightFontObject", font);
  }

  GetHighlightFontObject(): Font | null {
    return this.fontObjects.highlight;
  }

  SetDisabledFontObject(font: unknown): void {
    this.setSlotFont("disabled", "SetDisabledFontObject", font);
  }

  GetDisabledFontObject(): Font | null {
    return this.fontObjects.disabled;
  }

  private refreshFont(): void {
    const { normal, highlight, disabled } = this.fontObjects;
    let font = normal;
    if (!this.enabled) font = disabled ?? normal;
    else if (this.hovered || this.highlightLocked) font = highlight ?? normal;
    if (font !== null) this.fontString?.SetFontObject(font);
  }

  protected refreshVisuals(): void {
    const { normal, pushed, highlight, disabled } = this.textures;
    let current = normal;
    if (!this.enabled) current = disabled ?? normal;
    else if (this.state === "PUSHED") current = pushed ?? normal;
    for (const texture of [normal, pushed, disabled]) texture?.SetShown(texture === current);
    highlight?.SetShown((this.hovered && this.enabled) || this.highlightLocked);
    const [x, y] = this.enabled && this.state === "PUSHED" ? this.pushedTextOffset : [0, 0];
    this.fontString?.setNudge(x, y);
    this.refreshFont();
  }

  private setEnabledState(enabled: boolean): void {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    this.refreshVisuals();
    this.system.scripts.runScript(this, enabled ? "OnEnable" : "OnDisable", []);
  }

  Enable(): void {
    this.setEnabledState(true);
  }

  Disable(): void {
    this.setEnabledState(false);
  }

  SetEnabled(enabled: unknown): void {
    this.setEnabledState(luaTruthy(enabled));
  }

  IsEnabled(): boolean {
    return this.enabled;
  }

  SetMotionScriptsWhileDisabled(motionScripts: unknown): void {
    this.motionScriptsWhileDisabled = luaTruthy(motionScripts);
  }

  GetMotionScriptsWhileDisabled(): boolean {
    return this.motionScriptsWhileDisabled;
  }

  /** Whether `OnEnter` and `OnLeave` run: always while enabled, while disabled only with `SetMotionScriptsWhileDisabled(true)`. */
  runsMotionScripts(): boolean {
    return this.enabled || this.motionScriptsWhileDisabled;
  }

  /** The click types that run `OnClick`, as `"LeftButtonUp"`, `"RightButtonDown"`, `"AnyUp"` and so on. A new button takes `"LeftButtonUp"` only. */
  RegisterForClicks(...registrations: unknown[]): void {
    const usage = `Usage: ${this.label()}:RegisterForClicks([clickType1 [, clickType2...]])`;
    this.clicks = new Set(
      registrations.map((registration) => {
        const name = typeof registration === "string" ? registration.toLowerCase() : "";
        if (!CLICK_REGISTRATION.test(name)) throw new WidgetError(usage);
        return name;
      }),
    );
  }

  /** The mouse transitions that run `OnMouseDown` and `OnMouseUp`, named like click types; every transition does until this is called. */
  RegisterForMouse(...registrations: unknown[]): void {
    const usage = `Usage: ${this.label()}:RegisterForMouse([type1 [, type2...]])`;
    this.mouseTransitions = new Set(
      registrations.map((registration) => {
        const name = typeof registration === "string" ? registration.toLowerCase() : "";
        if (!CLICK_REGISTRATION.test(name)) throw new WidgetError(usage);
        return name;
      }),
    );
  }

  registersMouse(button: string, down: boolean): boolean {
    if (this.mouseTransitions === null) return true;
    const direction = down ? "down" : "up";
    return this.mouseTransitions.has(`any${direction}`) || this.mouseTransitions.has(`${button.toLowerCase()}${direction}`);
  }

  registersClick(button: string, down: boolean): boolean {
    const direction = down ? "down" : "up";
    return this.clicks.has(`any${direction}`) || this.clicks.has(`${button.toLowerCase()}${direction}`);
  }

  /** Runs `PreClick`, `OnClick` and `PostClick`; a disabled button does nothing. */
  Click(button?: unknown, down?: unknown): void {
    if (!this.enabled) return;
    const name = optionalString(button, `Usage: ${this.label()}:Click([button [, down]])`) ?? "LeftButton";
    const args = [name, luaTruthy(down)];
    this.system.scripts.runScript(this, "PreClick", args);
    this.activate();
    this.system.scripts.runScript(this, "OnClick", args);
    this.system.scripts.runScript(this, "PostClick", args);
  }

  protected activate(): void {}

  /** `"NORMAL"` or `"PUSHED"`; with `locked` the state stays until it is set again. */
  SetButtonState(state: unknown, locked?: unknown): void {
    this.state = checkEnum(state, BUTTON_STATES, `Usage: ${this.label()}:SetButtonState("state" [, locked])`);
    this.stateLocked = luaTruthy(locked);
    this.refreshVisuals();
  }

  GetButtonState(): string {
    return this.state;
  }

  /** Called when the mouse presses or releases this button; a locked state is kept. */
  setPressed(pressed: boolean): void {
    if (this.stateLocked) return;
    this.state = pressed ? "PUSHED" : "NORMAL";
    this.refreshVisuals();
  }

  /** Called when the mouse enters or leaves this button. */
  setHovered(hovered: boolean): void {
    this.hovered = hovered;
    this.refreshVisuals();
  }

  LockHighlight(): void {
    this.highlightLocked = true;
    this.refreshVisuals();
  }

  UnlockHighlight(): void {
    this.highlightLocked = false;
    this.refreshVisuals();
  }
}

/** A button that toggles on each click, before `OnClick` runs, and shows a texture while checked. */
export class CheckButton extends Button {
  private checked = false;
  private checkedTexture: Texture | null = null;
  private disabledCheckedTexture: Texture | null = null;

  protected override objectTypes(): ObjectTypes {
    return CHECK_BUTTON_TYPES;
  }

  SetChecked(checked: unknown): void {
    this.checked = luaTruthy(checked);
    this.refreshVisuals();
  }

  GetChecked(): boolean {
    return this.checked;
  }

  SetCheckedTexture(value: unknown): void {
    this.checkedTexture = this.adoptTexture(this.checkedTexture, value, "ARTWORK");
    this.refreshVisuals();
  }

  GetCheckedTexture(): Texture | null {
    return this.checkedTexture;
  }

  SetDisabledCheckedTexture(value: unknown): void {
    this.disabledCheckedTexture = this.adoptTexture(this.disabledCheckedTexture, value, "ARTWORK");
    this.refreshVisuals();
  }

  GetDisabledCheckedTexture(): Texture | null {
    return this.disabledCheckedTexture;
  }

  protected override activate(): void {
    this.checked = !this.checked;
    this.refreshVisuals();
  }

  protected override refreshVisuals(): void {
    super.refreshVisuals();
    const disabledChecked = this.checked && !this.enabled && this.disabledCheckedTexture !== null;
    this.checkedTexture?.SetShown(this.checked && !disabledChecked);
    this.disabledCheckedTexture?.SetShown(disabledChecked);
  }
}
