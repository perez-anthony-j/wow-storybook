import type { LuaFunctionRef, LuaRuntime, LuaTableRef, LuaValue } from "@wow-storybook/contracts";
import { EditBox, Frame, Region, WidgetError, type FrameSystem, type ScriptHost } from "../frames/index.ts";
import type { ErrorLog, Phase } from "./errors.ts";

type HostResult = LuaValue[] | LuaValue | void;
type FrameMethod = (frame: Frame, args: LuaValue[]) => HostResult;

interface ScriptEntry {
  handler: LuaFunctionRef | null;
  hooks: LuaFunctionRef[];
}

const VISIBILITY_METHODS = new Set(["Show", "Hide", "SetShown", "SetParent"]);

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
];

const SCRIPTS_BY_TYPE: ReadonlyArray<readonly [type: string, scripts: readonly string[]]> = [
  ["Frame", FRAME_SCRIPTS],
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

function frameLabel(frame: Frame): string {
  return frame.GetName() ?? "<unnamed>";
}

/**
 * Exposes the frame model to Lua. Each widget is a Lua table whose metatable
 * is shared by every widget of the same class, with `__index` pointing at a
 * table of methods. The methods are the model's own (every method whose name
 * starts with a capital letter) plus the script and event methods kept here.
 * A `WidgetError` thrown by the model becomes a Lua error at the calling line.
 */
export class WidgetBinding implements ScriptHost {
  readonly system: FrameSystem;
  private readonly lua: LuaRuntime;
  private readonly errors: ErrorLog;
  /** Returns the traceback of the Lua code that called the running host function. */
  readonly callerStack: () => string;
  private readonly tables = new Map<Region, LuaTableRef>();
  private readonly regions = new Map<LuaTableRef, Region>();
  private readonly metatables = new Map<Function, LuaTableRef>();
  private readonly hostMethods = new Map<string, LuaFunctionRef>();
  private readonly frameMethods: ReadonlyMap<string, FrameMethod>;
  private readonly scripts = new Map<Frame, Map<string, ScriptEntry>>();
  private readonly eventFrames = new Map<string, Frame[]>();
  private allEventFrames: Frame[] = [];

  /** `callerStack` returns the traceback of the Lua code that called the running host function. */
  constructor(lua: LuaRuntime, system: FrameSystem, errors: ErrorLog, callerStack: () => string) {
    this.lua = lua;
    this.system = system;
    this.errors = errors;
    this.callerStack = callerStack;
    system.scripts = this;
    this.frameMethods = new Map<string, FrameMethod>([
      ["SetScript", (frame, [script, handler]) => this.setScript(frame, script, handler)],
      ["GetScript", (frame, [script]) => this.scriptEntry(frame, this.checkScript(frame, script, "GetScript"))?.handler ?? null],
      ["HookScript", (frame, [script, hook]) => this.hookScript(frame, script, hook)],
      ["HasScript", (frame, [script]) => typeof script === "string" && this.supportedScript(frame, script) !== null],
      ["RegisterEvent", (frame, [event]) => this.registerEvent(frame, event)],
      ["UnregisterEvent", (frame, [event]) => this.unregisterEvent(frame, event)],
      ["RegisterAllEvents", (frame) => this.registerAllEvents(frame)],
      ["UnregisterAllEvents", (frame) => this.unregisterAllEvents(frame)],
      ["IsEventRegistered", (frame, [event]) => this.isEventRegistered(frame, event)],
    ]);
  }

  /** The Lua table for `region`, created with its class metatable on first use. A named region becomes a global. */
  tableOf(region: Region): LuaTableRef {
    const existing = this.tables.get(region);
    if (existing !== undefined) return existing;
    const table = this.lua.createTable();
    this.lua.setMetatable(table, this.metatableFor(region));
    this.tables.set(region, table);
    this.regions.set(table, region);
    const name = region.GetName();
    if (name !== null) this.lua.setGlobal(name, table);
    return table;
  }

  /** The region whose Lua table is `value`, or null when `value` is not a widget table. */
  regionOf(value: LuaValue | undefined): Region | null {
    return isTable(value) ? (this.regions.get(value) ?? null) : null;
  }

  /** `CreateFrame(frameType [, name, parent])` without templates. */
  createFrame(frameType: LuaValue | undefined, name: LuaValue | undefined, parent: LuaValue | undefined): Frame {
    return this.system.CreateFrame(frameType, name, this.fromLua(parent));
  }

  /** Sets the handler of `script` on `frame`, as `SetScript` does. Returns false when the frame has no such script. */
  setHandler(frame: Frame, script: string, handler: LuaFunctionRef): boolean {
    const name = this.supportedScript(frame, script);
    if (name === null) return false;
    const entries = this.scripts.get(frame) ?? new Map<string, ScriptEntry>();
    this.scripts.set(frame, entries);
    entries.set(name, { handler, hooks: [] });
    return true;
  }

  /** Runs `OnEvent` on every frame registered for `event`, in registration order. */
  fireEvent(event: string, args: LuaValue[]): void {
    const registered = this.eventFrames.get(event) ?? [];
    const targets = [...registered, ...this.allEventFrames.filter((frame) => !registered.includes(frame))];
    for (const frame of targets) this.runScript(frame, "OnEvent", [event, ...args], "event");
  }

  /** Runs `OnUpdate` on every visible frame, parents before children. */
  update(elapsed: number): void {
    for (const frame of this.system.allFrames()) {
      if (frame.IsVisible() && this.scripts.get(frame)?.has("OnUpdate")) this.runScript(frame, "OnUpdate", [elapsed]);
    }
  }

  /** Runs the handler and hooks of `script` on `frame` with `self` and `args`; model objects in `args` become their Lua tables. */
  runScript(frame: Frame, script: string, args: readonly unknown[], phase: Phase = "script"): void {
    const entry = this.scripts.get(frame)?.get(script);
    if (entry === undefined) return;
    const self = this.tableOf(frame);
    const luaArgs = args.map((arg) => this.toLua(arg));
    const handlers = entry.handler === null ? [...entry.hooks] : [entry.handler, ...entry.hooks];
    for (const handler of handlers) this.errors.call(phase, handler, [self, ...luaArgs]);
  }

  private metatableFor(region: Region): LuaTableRef {
    const existing = this.metatables.get(region.constructor);
    if (existing !== undefined) return existing;
    const methods = this.lua.createTable();
    const names = modelMethodNames(Object.getPrototypeOf(region));
    if (region instanceof Frame) names.push(...this.frameMethods.keys());
    for (const name of names) this.lua.setField(methods, name, this.hostMethod(name));
    const metatable = this.lua.createTable();
    this.lua.setField(metatable, "__index", methods);
    this.metatables.set(region.constructor, metatable);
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
    const region = this.selfRegion(self);
    const frameMethod = this.frameMethods.get(name);
    if (frameMethod !== undefined) {
      const frame = region.asFrame();
      if (frame === null) throw new WidgetError("Wrong object type for member function");
      return frameMethod(frame, args);
    }
    const method: unknown = Reflect.get(region, name);
    if (typeof method !== "function") throw new WidgetError("Wrong object type for member function");
    const invoke = (): unknown => Reflect.apply(method, region, args.map((arg) => this.fromLua(arg)));
    const frame = region.asFrame();
    return this.toLuaResult(frame !== null && VISIBILITY_METHODS.has(name) ? this.withVisibility(frame, invoke) : invoke());
  }

  private selfRegion(self: LuaValue | undefined): Region {
    if (!isTable(self)) throw new WidgetError("Attempt to find 'this' in non-table object (used '.' instead of ':' ?)");
    const region = this.regions.get(self);
    if (region === undefined) throw new WidgetError("Attempt to find 'this' in non-framescript object");
    return region;
  }

  private fromLua(value: LuaValue | undefined): unknown {
    return isTable(value) ? (this.regions.get(value) ?? value) : value;
  }

  private toLuaResult(value: unknown): HostResult {
    if (value === undefined) return;
    return Array.isArray(value) ? value.map((item: unknown) => this.toLua(item)) : this.toLua(value);
  }

  private toLua(value: unknown): LuaValue {
    if (value === null || typeof value === "boolean" || typeof value === "number" || typeof value === "string") return value;
    if (value instanceof Region) return this.tableOf(value);
    if (isTable(value) || isFunction(value)) return value;
    throw new Error(`widget method returned a value Lua cannot hold: ${typeof value}`);
  }

  private withVisibility(frame: Frame, action: () => unknown): unknown {
    const subtree = [frame];
    for (let index = 0; index < subtree.length; index++) subtree.push(...(subtree[index]?.GetChildren() ?? []));
    const before = subtree.map((member) => member.IsVisible());
    const result = action();
    subtree.forEach((member, index) => {
      const visible = member.IsVisible();
      if (visible === before[index]) return;
      if (member instanceof EditBox) member.visibilityChanged(visible);
      this.runScript(member, visible ? "OnShow" : "OnHide", []);
    });
    return result;
  }

  private supportedScript(frame: Frame, script: string): string | null {
    const wanted = script.toLowerCase();
    for (const [type, scripts] of SCRIPTS_BY_TYPE) {
      if (!frame.IsObjectType(type)) continue;
      const match = scripts.find((candidate) => candidate.toLowerCase() === wanted);
      if (match !== undefined) return match;
    }
    return null;
  }

  private checkScript(frame: Frame, script: LuaValue | undefined, method: string): string {
    if (typeof script !== "string") throw new WidgetError(`Usage: ${frameLabel(frame)}:${method}("type", function)`);
    const supported = this.supportedScript(frame, script);
    if (supported === null) throw new WidgetError(`${frameLabel(frame)}:${method}(): Doesn't have a "${script}" script`);
    return supported;
  }

  private scriptEntry(frame: Frame, script: string): ScriptEntry | undefined {
    return this.scripts.get(frame)?.get(script);
  }

  private setScript(frame: Frame, script: LuaValue | undefined, handler: LuaValue | undefined): void {
    const name = this.checkScript(frame, script, "SetScript");
    const entries = this.scripts.get(frame) ?? new Map<string, ScriptEntry>();
    this.scripts.set(frame, entries);
    if (handler === null || handler === undefined) entries.delete(name);
    else if (isFunction(handler)) entries.set(name, { handler, hooks: [] });
    else throw new WidgetError(`Usage: ${frameLabel(frame)}:SetScript("type", function)`);
  }

  private hookScript(frame: Frame, script: LuaValue | undefined, hook: LuaValue | undefined): void {
    const name = this.checkScript(frame, script, "HookScript");
    if (!isFunction(hook)) throw new WidgetError(`Usage: ${frameLabel(frame)}:HookScript("type", function)`);
    const entries = this.scripts.get(frame) ?? new Map<string, ScriptEntry>();
    this.scripts.set(frame, entries);
    const entry = entries.get(name);
    if (entry === undefined) entries.set(name, { handler: hook, hooks: [] });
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
    return true;
  }

  private unregisterEvent(frame: Frame, event: LuaValue | undefined): void {
    const name = this.checkEvent(frame, event, "UnregisterEvent");
    const frames = this.eventFrames.get(name);
    if (frames?.includes(frame)) frames.splice(frames.indexOf(frame), 1);
  }

  private registerAllEvents(frame: Frame): void {
    if (!this.allEventFrames.includes(frame)) this.allEventFrames.push(frame);
  }

  private unregisterAllEvents(frame: Frame): void {
    for (const frames of this.eventFrames.values()) if (frames.includes(frame)) frames.splice(frames.indexOf(frame), 1);
    this.allEventFrames = this.allEventFrames.filter((member) => member !== frame);
  }

  private isEventRegistered(frame: Frame, event: LuaValue | undefined): boolean {
    const name = this.checkEvent(frame, event, "IsEventRegistered");
    return (this.eventFrames.get(name)?.includes(frame) ?? false) || this.allEventFrames.includes(frame);
  }
}
