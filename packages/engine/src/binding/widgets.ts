import type { LuaFunctionRef, LuaRuntime, LuaTableRef, LuaValue } from "@wow-storybook/contracts";
import { Animation, AnimationGroup, EditBox, Font, Frame, Region, WidgetError, type FrameSystem, type ScriptHost } from "../frames/index.ts";
import type { ErrorLog, Phase } from "./errors.ts";

type HostResult = LuaValue[] | LuaValue | void;
/** Anything that can have scripts: frames, animation groups and animations. */
export type ScriptObject = Frame | AnimationGroup | Animation;
type ScriptMethod = (object: ScriptObject, args: LuaValue[]) => HostResult;
type FrameMethod = (frame: Frame, args: LuaValue[]) => HostResult;
type WidgetObject = Region | Font | AnimationGroup | Animation;
/** The class of a widget object. */
export type WidgetClass = abstract new (...args: never[]) => WidgetObject;

function widgetClass(object: WidgetObject): WidgetClass {
  return Object.getPrototypeOf(object).constructor;
}

/** The handlers of one script: an intrinsic's before and after the object's own handler and its hooks. */
interface ScriptEntry {
  handler: LuaFunctionRef | null;
  hooks: LuaFunctionRef[];
  before: LuaFunctionRef[];
  after: LuaFunctionRef[];
}

function emptyEntry(): ScriptEntry {
  return { handler: null, hooks: [], before: [], after: [] };
}

const VISIBILITY_METHODS = new Set(["Show", "Hide", "SetShown", "SetParent", "SetOwner", "FadeOut"]);

const FRAME_SCRIPTS = [
  "OnLoad",
  "OnShow",
  "OnHide",
  "OnEvent",
  "OnUpdate",
  "OnSizeChanged",
  "OnEnter",
  "OnLeave",
  "OnMouseDown",
  "OnMouseUp",
  "OnMouseWheel",
  "OnDragStart",
  "OnDragStop",
  "OnReceiveDrag",
  "OnKeyDown",
  "OnKeyUp",
  "OnChar",
  "OnAttributeChanged",
  "OnEnable",
  "OnDisable",
  "OnHyperlinkClick",
  "OnHyperlinkEnter",
  "OnHyperlinkLeave",
  "OnGamePadButtonDown",
  "OnGamePadButtonUp",
  "OnGamePadStick",
];

const ANIMATION_SCRIPTS = ["OnLoad", "OnPlay", "OnPause", "OnStop", "OnFinished", "OnUpdate"];

const SCRIPTS_BY_TYPE: ReadonlyArray<readonly [type: string, scripts: readonly string[]]> = [
  ["Frame", FRAME_SCRIPTS],
  ["AnimationGroup", [...ANIMATION_SCRIPTS, "OnLoop"]],
  ["Animation", ANIMATION_SCRIPTS],
  ["Button", ["OnClick", "PreClick", "PostClick", "OnDoubleClick"]],
  [
    "EditBox",
    [
      "OnTextChanged",
      "OnTextSet",
      "OnEnterPressed",
      "OnEscapePressed",
      "OnTabPressed",
      "OnSpacePressed",
      "OnArrowPressed",
      "OnEditFocusGained",
      "OnEditFocusLost",
      "OnCursorChanged",
      "OnInputLanguageChanged",
      "OnCharComposition",
    ],
  ],
  ["GameTooltip", ["OnTooltipCleared", "OnTooltipSetDefaultAnchor", "OnTooltipAddMoney"]],
  ["ScrollFrame", ["OnScrollRangeChanged", "OnHorizontalScroll", "OnVerticalScroll"]],
  ["Slider", ["OnValueChanged", "OnMinMaxChanged"]],
  ["StatusBar", ["OnValueChanged", "OnMinMaxChanged"]],
];

export function isFunction(value: unknown): value is LuaFunctionRef {
  return value !== null && typeof value === "object" && "kind" in value && value.kind === "function";
}

export function isTable(value: unknown): value is LuaTableRef {
  return value !== null && typeof value === "object" && "kind" in value && value.kind === "table";
}

function modelMethodNames(prototype: object): string[] {
  const names = new Set<string>();
  for (let current: object | null = prototype; current !== null && current !== Object.prototype; current = Object.getPrototypeOf(current)) {
    for (const name of Object.getOwnPropertyNames(current)) {
      if (/^[A-Z]/.test(name) && typeof Object.getOwnPropertyDescriptor(current, name)?.value === "function") names.add(name);
    }
  }
  return [...names];
}

function frameLabel(object: ScriptObject): string {
  return object.GetName() ?? "<unnamed>";
}

/**
 * Exposes the frame model to Lua. Each widget is a Lua table whose metatable
 * is shared by every widget of the same class, with `__index` pointing at a
 * table of methods. The methods are the model's own (every method whose name
 * starts with a capital letter) plus the script methods kept here, which
 * frames, animation groups and animations have, and the event methods, which
 * only frames have. A script runs an intrinsic's `precall` handlers, then the
 * object's handler and its hooks, then the intrinsic's `postcall` handlers.
 * A `WidgetError` thrown by the model becomes a Lua error at the calling line.
 */
export class WidgetBinding implements ScriptHost {
  readonly system: FrameSystem;
  private readonly lua: LuaRuntime;
  private readonly errors: ErrorLog;
  /** Returns the traceback of the Lua code that called the running host function. */
  readonly callerStack: () => string;
  private readonly tables = new Map<WidgetObject, LuaTableRef>();
  private readonly objects = new Map<LuaTableRef, WidgetObject>();
  private readonly metatables = new Map<WidgetClass, LuaTableRef>();
  private readonly hostMethods = new Map<string, LuaFunctionRef>();
  private readonly scriptMethods: ReadonlyMap<string, ScriptMethod>;
  private readonly frameMethods: ReadonlyMap<string, FrameMethod>;
  private readonly scripts = new Map<ScriptObject, Map<string, ScriptEntry>>();
  private readonly eventFrames = new Map<string, Frame[]>();
  private readonly unitFilters = new Map<Frame, Map<string, ReadonlySet<string>>>();
  private readonly format: LuaFunctionRef;
  private allEventFrames: Frame[] = [];

  /** `callerStack` returns the traceback of the Lua code that called the running host function. */
  constructor(lua: LuaRuntime, system: FrameSystem, errors: ErrorLog, callerStack: () => string) {
    this.lua = lua;
    this.system = system;
    this.errors = errors;
    this.callerStack = callerStack;
    system.scripts = this;
    const format = lua.run("return string.format", "=format").values[0];
    if (!isFunction(format)) throw new Error("string.format is not a function");
    this.format = format;
    this.scriptMethods = new Map<string, ScriptMethod>([
      ["SetScript", (object, [script, handler]) => this.setScript(object, script, handler)],
      ["GetScript", (object, [script]) => this.scriptEntry(object, this.checkScript(object, script, "GetScript"))?.handler ?? null],
      ["HookScript", (object, [script, hook]) => this.hookScript(object, script, hook)],
      ["HasScript", (object, [script]) => typeof script === "string" && this.supportedScript(object, script) !== null],
    ]);
    this.frameMethods = new Map<string, FrameMethod>([
      ["RegisterEvent", (frame, [event]) => this.registerEvent(frame, event)],
      ["RegisterUnitEvent", (frame, [event, ...units]) => this.registerUnitEvent(frame, event, units)],
      ["UnregisterEvent", (frame, [event]) => this.unregisterEvent(frame, event)],
      ["RegisterAllEvents", (frame) => this.registerAllEvents(frame)],
      ["UnregisterAllEvents", (frame) => this.unregisterAllEvents(frame)],
      ["IsEventRegistered", (frame, [event]) => this.isEventRegistered(frame, event)],
    ]);
  }

  /** The Lua table for `object`, created with its class metatable on first use. A named object becomes a global. */
  tableOf(object: WidgetObject): LuaTableRef {
    const existing = this.tables.get(object);
    if (existing !== undefined) return existing;
    const table = this.lua.createTable();
    this.lua.setMetatable(table, this.metatableOf(widgetClass(object)));
    this.tables.set(object, table);
    this.objects.set(table, object);
    const name = object.GetName();
    if (name !== null) this.lua.setGlobal(name, table);
    return table;
  }

  /** Whether `value` is the Lua table of a widget object. */
  isWidget(value: LuaValue | undefined): boolean {
    return isTable(value) && this.objects.has(value);
  }

  /** The region whose Lua table is `value`, or null when `value` is not a region's table. */
  regionOf(value: LuaValue | undefined): Region | null {
    const object = isTable(value) ? this.objects.get(value) : undefined;
    return object instanceof Region ? object : null;
  }

  /** `CreateFrame(frameType [, name, parent])` without templates. */
  createFrame(frameType: LuaValue | undefined, name: LuaValue | undefined, parent: LuaValue | undefined): Frame {
    return this.system.CreateFrame(frameType, name, this.fromLua(parent));
  }

  /**
   * Sets the handler of `script` on `object`, as `SetScript` does, or with
   * `order` adds an intrinsic's handler that runs before (`precall`) or after
   * (`postcall`) the object's own and that `SetScript` leaves in place.
   * Returns false when the object has no such script.
   */
  setHandler(object: ScriptObject, script: string, handler: LuaFunctionRef, order: "precall" | "postcall" | null = null): boolean {
    const name = this.supportedScript(object, script);
    if (name === null) return false;
    const entry = this.entry(object, name);
    if (order === "precall") entry.before.push(handler);
    else if (order === "postcall") entry.after.push(handler);
    else {
      entry.handler = handler;
      entry.hooks = [];
    }
    return true;
  }

  private entry(object: ScriptObject, script: string): ScriptEntry {
    const entries = this.scripts.get(object) ?? new Map<string, ScriptEntry>();
    this.scripts.set(object, entries);
    const entry = entries.get(script) ?? emptyEntry();
    entries.set(script, entry);
    return entry;
  }

  /** Runs `OnEvent` on every frame registered for `event`, in registration order. */
  fireEvent(event: string, args: LuaValue[]): void {
    const registered = this.eventFrames.get(event) ?? [];
    const targets = [...registered, ...this.allEventFrames.filter((frame) => !registered.includes(frame))];
    const unit = args[0];
    for (const frame of targets) {
      const units = this.unitFilters.get(frame)?.get(event);
      if (units !== undefined && !(typeof unit === "string" && units.has(unit))) continue;
      this.runScript(frame, "OnEvent", [event, ...args], "event");
    }
  }

  /** Runs `OnUpdate` on every visible frame, parents before children. */
  update(elapsed: number): void {
    for (const frame of this.system.allFrames()) {
      if (frame.IsVisible() && this.scripts.get(frame)?.has("OnUpdate")) this.runScript(frame, "OnUpdate", [elapsed]);
    }
  }

  regionNamed(region: Region): void {
    this.tableOf(region);
  }

  /** Runs the handler and hooks of `script` on `object` with `self` and `args`; model objects in `args` become their Lua tables. */
  runScript(object: ScriptObject, script: string, args: readonly unknown[], phase: Phase = "script"): void {
    const entry = this.scripts.get(object)?.get(script);
    if (entry === undefined) return;
    const self = this.tableOf(object);
    const luaArgs = args.map((arg) => this.toLua(arg));
    const handlers = [...entry.before, ...(entry.handler === null ? [] : [entry.handler]), ...entry.hooks, ...entry.after];
    for (const handler of handlers) this.errors.call(phase, handler, [self, ...luaArgs]);
  }

  /** The metatable every widget of class `type` shares. */
  metatableOf(type: WidgetClass): LuaTableRef {
    const existing = this.metatables.get(type);
    if (existing !== undefined) return existing;
    const methods = this.lua.createTable();
    const { prototype } = type;
    const names = modelMethodNames(prototype);
    const isA = (base: WidgetClass): boolean => prototype === base.prototype || prototype instanceof base;
    if (isA(Frame) || isA(AnimationGroup) || isA(Animation)) names.push(...this.scriptMethods.keys());
    if (isA(Frame)) names.push(...this.frameMethods.keys());
    if (names.includes("SetText")) names.push("SetFormattedText");
    for (const name of names) this.lua.setField(methods, name, this.hostMethod(name));
    const metatable = this.lua.createTable();
    this.lua.setField(metatable, "__index", methods);
    this.metatables.set(type, metatable);
    return metatable;
  }

  private hostMethod(name: string): LuaFunctionRef {
    const existing = this.hostMethods.get(name);
    if (existing !== undefined) return existing;
    const fn = this.lua.createFunction(name, (...args) => this.dispatch(name, args));
    this.hostMethods.set(name, fn);
    return fn;
  }

  private dispatch(name: string, [self, ...args]: LuaValue[]): HostResult {
    const object = this.selfObject(self);
    const frame = object instanceof Region ? object.asFrame() : null;
    const scriptMethod = this.scriptMethods.get(name);
    if (scriptMethod !== undefined) {
      const scripted = frame ?? (object instanceof AnimationGroup || object instanceof Animation ? object : null);
      if (scripted === null) throw new WidgetError("Wrong object type for member function");
      return scriptMethod(scripted, args);
    }
    const frameMethod = this.frameMethods.get(name);
    if (frameMethod !== undefined) {
      if (frame === null) throw new WidgetError("Wrong object type for member function");
      return frameMethod(frame, args);
    }
    if (name === "SetFormattedText") return this.setFormattedText(object, args);
    const method: unknown = Reflect.get(object, name);
    if (typeof method !== "function") throw new WidgetError("Wrong object type for member function");
    const invoke = (): unknown => Reflect.apply(method, object, args.map((arg) => this.fromLua(arg)));
    return this.toLuaResult(frame !== null && VISIBILITY_METHODS.has(name) ? this.withVisibility(frame, invoke) : invoke());
  }

  private setFormattedText(object: WidgetObject, [format, ...args]: LuaValue[]): void {
    const { values, error } = this.lua.call(this.format, [format ?? null, ...args]);
    if (error !== null) throw new WidgetError(error.message);
    Reflect.apply(Reflect.get(object, "SetText"), object, [values[0]]);
  }

  private selfObject(self: LuaValue | undefined): WidgetObject {
    if (!isTable(self)) throw new WidgetError("Attempt to find 'this' in non-table object (used '.' instead of ':' ?)");
    const object = this.objects.get(self);
    if (object === undefined) throw new WidgetError("Attempt to find 'this' in non-framescript object");
    return object;
  }

  private fromLua(value: LuaValue | undefined): unknown {
    return isTable(value) ? (this.objects.get(value) ?? value) : value;
  }

  private toLuaResult(value: unknown): HostResult {
    if (value === undefined) return;
    return Array.isArray(value) ? value.map((item: unknown) => this.toLua(item)) : this.toLua(value);
  }

  private toLua(value: unknown): LuaValue {
    if (value === null || typeof value === "boolean" || typeof value === "number" || typeof value === "string") return value;
    if (value instanceof Region || value instanceof Font || value instanceof AnimationGroup || value instanceof Animation) return this.tableOf(value);
    if (isTable(value) || isFunction(value)) return value;
    throw new Error(`widget method returned a value Lua cannot hold: ${typeof value}`);
  }

  private withVisibility(frame: Frame, action: () => unknown): unknown {
    const subtree = [frame];
    for (let index = 0; index < subtree.length; index++) subtree.push(...(subtree[index]?.GetChildren() ?? []));
    const before = subtree.map((member) => member.IsVisible());
    const result = action();
    if (subtree.some((member, index) => member.IsVisible() !== before[index])) this.system.invalidate();
    subtree.forEach((member, index) => {
      const visible = member.IsVisible();
      if (visible === before[index]) return;
      if (member instanceof EditBox) member.visibilityChanged(visible);
      this.runScript(member, visible ? "OnShow" : "OnHide", []);
    });
    return result;
  }

  private supportedScript(object: ScriptObject, script: string): string | null {
    const wanted = script.toLowerCase();
    for (const [type, scripts] of SCRIPTS_BY_TYPE) {
      if (!object.IsObjectType(type)) continue;
      const match = scripts.find((candidate) => candidate.toLowerCase() === wanted);
      if (match !== undefined) return match;
    }
    return null;
  }

  private checkScript(object: ScriptObject, script: LuaValue | undefined, method: string): string {
    if (typeof script !== "string") throw new WidgetError(`Usage: ${frameLabel(object)}:${method}("type", function)`);
    const supported = this.supportedScript(object, script);
    if (supported === null) throw new WidgetError(`${frameLabel(object)}:${method}(): Doesn't have a "${script}" script`);
    return supported;
  }

  private scriptEntry(object: ScriptObject, script: string): ScriptEntry | undefined {
    return this.scripts.get(object)?.get(script);
  }

  private setScript(object: ScriptObject, script: LuaValue | undefined, handler: LuaValue | undefined): void {
    const name = this.checkScript(object, script, "SetScript");
    if (handler !== null && handler !== undefined && !isFunction(handler)) throw new WidgetError(`Usage: ${frameLabel(object)}:SetScript("type", function)`);
    const entry = this.entry(object, name);
    entry.handler = handler ?? null;
    entry.hooks = [];
  }

  private hookScript(object: ScriptObject, script: LuaValue | undefined, hook: LuaValue | undefined): void {
    const name = this.checkScript(object, script, "HookScript");
    if (!isFunction(hook)) throw new WidgetError(`Usage: ${frameLabel(object)}:HookScript("type", function)`);
    const entry = this.entry(object, name);
    if (entry.handler === null) entry.handler = hook;
    else entry.hooks.push(hook);
  }

  private checkEvent(frame: Frame, event: LuaValue | undefined, method: string): string {
    if (typeof event !== "string") throw new WidgetError(`Usage: ${frameLabel(frame)}:${method}(event)`);
    return event;
  }

  private registerEvent(frame: Frame, event: LuaValue | undefined): boolean {
    const name = this.checkEvent(frame, event, "RegisterEvent");
    const frames = this.eventFrames.get(name) ?? [];
    if (!frames.includes(frame)) frames.push(frame);
    this.eventFrames.set(name, frames);
    this.unitFilters.get(frame)?.delete(name);
    return true;
  }

  /** Registers `event` for `frame` so that it runs `OnEvent` only for events whose first argument is one of `units`. */
  private registerUnitEvent(frame: Frame, event: LuaValue | undefined, units: LuaValue[]): boolean {
    const name = this.checkEvent(frame, event, "RegisterUnitEvent");
    this.registerEvent(frame, name);
    const filters = this.unitFilters.get(frame) ?? new Map<string, ReadonlySet<string>>();
    this.unitFilters.set(frame, filters);
    filters.set(name, new Set(units.filter((unit): unit is string => typeof unit === "string")));
    return true;
  }

  private unregisterEvent(frame: Frame, event: LuaValue | undefined): void {
    const name = this.checkEvent(frame, event, "UnregisterEvent");
    const frames = this.eventFrames.get(name);
    if (frames?.includes(frame)) frames.splice(frames.indexOf(frame), 1);
    this.unitFilters.get(frame)?.delete(name);
  }

  private registerAllEvents(frame: Frame): void {
    if (!this.allEventFrames.includes(frame)) this.allEventFrames.push(frame);
  }

  private unregisterAllEvents(frame: Frame): void {
    this.unitFilters.delete(frame);
    for (const frames of this.eventFrames.values()) if (frames.includes(frame)) frames.splice(frames.indexOf(frame), 1);
    this.allEventFrames = this.allEventFrames.filter((member) => member !== frame);
  }

  private isEventRegistered(frame: Frame, event: LuaValue | undefined): boolean {
    const name = this.checkEvent(frame, event, "IsEventRegistered");
    return (this.eventFrames.get(name)?.includes(frame) ?? false) || this.allEventFrames.includes(frame);
  }
}
