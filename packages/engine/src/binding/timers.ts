import type { LuaFunctionRef, LuaRuntime, LuaTableRef, LuaValue } from "@wow-storybook/contracts";
import { ScrollFrame } from "../frames/index.ts";
import type { ErrorLog } from "./errors.ts";
import { isFunction, isTable, type WidgetBinding } from "./widgets.ts";

/** The value `GetTime()` returns before the first `advance`. */
export const START_TIME = 1000;

interface Timer {
  readonly seq: number;
  readonly interval: number;
  readonly callback: LuaFunctionRef;
  readonly handle: LuaTableRef | null;
  readonly ticker: boolean;
  due: number;
  remaining: number | null;
  cancelled: boolean;
}

/**
 * The preview's clock. Time moves only when `advance` is called; each call is
 * one client frame: every timer due by the new time fires once, in due order,
 * then `OnUpdate` runs on visible frames with the whole step as `elapsed`,
 * then scroll frames whose scroll range changed run `OnScrollRangeChanged`.
 * A timer created during a frame fires on a later frame at the earliest.
 * `GetTime` and `GetTimePreciseSec` read this clock.
 */
export class Clock {
  private readonly lua: LuaRuntime;
  private readonly errors: ErrorLog;
  private readonly widgets: WidgetBinding;
  private readonly handles = new Map<LuaTableRef, Timer>();
  private readonly handleMetatable: LuaTableRef;
  private timers: Timer[] = [];
  private nextSeq = 1;
  private time = START_TIME;

  constructor(lua: LuaRuntime, errors: ErrorLog, widgets: WidgetBinding) {
    this.lua = lua;
    this.errors = errors;
    this.widgets = widgets;
    const methods = lua.createTable();
    lua.setField(methods, "Cancel", lua.createFunction("Cancel", (self) => this.cancel(self)));
    lua.setField(methods, "IsCancelled", lua.createFunction("IsCancelled", (self) => this.handleTimer(self, "IsCancelled").cancelled));
    this.handleMetatable = lua.createTable();
    lua.setField(this.handleMetatable, "__index", methods);
  }

  get now(): number {
    return this.time;
  }

  /** Sets `C_Timer`, `GetTime` and `GetTimePreciseSec` in the Lua globals. */
  install(): void {
    const { lua } = this;
    const namespace = lua.createTable();
    lua.setField(namespace, "After", lua.createFunction("After", (seconds, callback) => {
      this.schedule("After", seconds, callback, null, false);
    }));
    lua.setField(namespace, "NewTimer", lua.createFunction("NewTimer", (seconds, callback) => this.schedule("NewTimer", seconds, callback, null, true)));
    lua.setField(namespace, "NewTicker", lua.createFunction("NewTicker", (seconds, callback, iterations) => {
      const count = typeof iterations === "number" && iterations > 0 ? Math.floor(iterations) : null;
      return this.schedule("NewTicker", seconds, callback, count, true);
    }));
    lua.setGlobal("C_Timer", namespace);
    lua.setGlobal("GetTime", lua.createFunction("GetTime", () => this.time));
    lua.setGlobal("GetTimePreciseSec", lua.createFunction("GetTimePreciseSec", () => this.time));
  }

  /** Runs one client frame `seconds` long. */
  advance(seconds: number): void {
    this.time += seconds;
    const due = this.timers.filter((timer) => timer.due <= this.time).sort((a, b) => a.due - b.due || a.seq - b.seq);
    for (const timer of due) {
      if (timer.cancelled) continue;
      if (timer.remaining !== null) timer.remaining -= 1;
      if (!timer.ticker || timer.remaining === 0) this.finish(timer);
      this.errors.call("timer", timer.callback, timer.handle === null ? [] : [timer.handle]);
      if (this.timers.includes(timer)) timer.due = this.time + timer.interval;
    }
    this.widgets.update(seconds);
    for (const frame of this.widgets.system.allFrames()) if (frame instanceof ScrollFrame) frame.refreshScrollRange();
    this.widgets.system.input.refreshHover();
  }

  private schedule(method: string, seconds: LuaValue | undefined, callback: LuaValue | undefined, iterations: number | null, withHandle: boolean): LuaTableRef | undefined {
    if (typeof seconds !== "number" || !isFunction(callback)) throw new Error(`Usage: C_Timer.${method}(seconds, callback)`);
    const handle = withHandle ? this.lua.createTable() : null;
    const ticker = method === "NewTicker";
    const timer: Timer = { seq: this.nextSeq++, interval: seconds, callback, handle, ticker, due: this.time + seconds, remaining: iterations, cancelled: false };
    this.timers.push(timer);
    if (handle === null) return undefined;
    this.lua.setMetatable(handle, this.handleMetatable);
    this.handles.set(handle, timer);
    return handle;
  }

  private finish(timer: Timer): void {
    this.timers = this.timers.filter((member) => member !== timer);
  }

  private handleTimer(self: LuaValue | undefined, method: string): Timer {
    const timer = isTable(self) ? this.handles.get(self) : undefined;
    if (timer === undefined) throw new Error(`Usage: timer:${method}()`);
    return timer;
  }

  private cancel(self: LuaValue | undefined): void {
    const timer = this.handleTimer(self, "Cancel");
    timer.cancelled = true;
    this.finish(timer);
  }
}
