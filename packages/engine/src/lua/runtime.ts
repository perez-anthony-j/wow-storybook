import type {
  HostFunction,
  LuaCallResult,
  LuaFunctionRef,
  LuaRuntime,
  LuaTableRef,
  LuaValue,
} from "@wow-storybook/contracts";
import { LUA_GLOBALSINDEX, LUA_MULTRET, LUA_REGISTRYINDEX, LuaApi, LuaReturn, LuaType } from "wasmoon-lua5.1";
import { WOW_ENVIRONMENT_LUA } from "./wow-environment.ts";

type LuaState = number;
type LuaRef = LuaTableRef | LuaFunctionRef;
export type LuaError = NonNullable<LuaCallResult["error"]>;

interface Registration {
  pointer: number;
  ref: number;
  weak: WeakRef<LuaRef>;
}

const ERROR_HANDLER_LUA = `
local names = ...
local traceback, getinfo, tostring, type, error, assert = debug.traceback, debug.getinfo, tostring, type, error, assert
return function(message)
  local info = getinfo(2, "nSf")
  local call = info and info.what == "C" and info.func ~= error and info.func ~= assert and (names[info.func] or info.name) or nil
  if type(message) ~= "string" then
    message = tostring(message)
  end
  return { message, traceback("", 2), call }
end
`;

const POSITION = /^(.+?):(\d+): /s;
const TRACEBACK_HEADER = /^\nstack traceback:\n/;

/**
 * A {@link LuaRuntime} with the hooks the preview host needs beyond the
 * engine contract.
 */
export interface WowLuaRuntime extends LuaRuntime {
  /**
   * Registers the listener that receives every error reaching the client's
   * default error handler (the one `geterrorhandler()` returns until an addon
   * calls `seterrorhandler`), such as an error inside `securecall`. Replaces
   * any earlier listener; errors raised while none is registered are dropped.
   */
  onUnhandledError(listener: (error: LuaError) => void): void;
}

/**
 * Creates a Lua 5.1 state with the WoW client's global environment. The
 * WebAssembly module loads asynchronously; every method on the returned
 * runtime is synchronous. `wasmUrl` overrides where the `.wasm` file is
 * fetched from, for bundled browser pages that do not serve it beside the
 * wasmoon module.
 *
 * `date` and `time` use the host's local time zone, as the client uses the
 * player's. `GetTime`, `GetTimePreciseSec` and `debugprofilestop` read the
 * host's `performance.now()`.
 */
export async function createLuaRuntime(wasmUrl?: string): Promise<WowLuaRuntime> {
  const api = await LuaApi.initialize(wasmUrl);
  return new WasmLuaRuntime(api);
}

class WasmLuaRuntime implements WowLuaRuntime {
  private readonly api: LuaApi;
  private readonly L: LuaState;
  private readonly refs = new WeakMap<LuaRef, number>();
  private readonly byPointer = new Map<number, WeakRef<LuaRef>>();
  private readonly finalizer: FinalizationRegistry<Registration>;
  private readonly hostFunctions = new Map<number, HostFunction>();
  private readonly hostNames: LuaTableRef;
  private readonly chunkNames = new Set<string>();
  private readonly callTrampoline: number;
  private readonly hostMetatableRef: number;
  private readonly errorHandlerRef: number;
  private readonly indexRef: number;
  private readonly assignRef: number;
  private nextHostId = 1;
  private closed = false;
  private unhandledListener: ((error: LuaError) => void) | null = null;

  constructor(api: LuaApi) {
    this.api = api;
    this.L = api.luaL_newstate();
    api.luaL_openlibs(this.L);

    this.finalizer = new FinalizationRegistry((registration) => this.release(registration));
    this.callTrampoline = api.module.addFunction((L: LuaState) => this.invokeHost(L), "ii");
    const gcTrampoline = api.module.addFunction((L: LuaState) => this.collectHost(L), "ii");

    api.lua_createtable(this.L, 0, 1);
    api.lua_pushcclosure(this.L, gcTrampoline, 0);
    api.lua_setfield(this.L, -2, "__gc");
    this.hostMetatableRef = api.luaL_ref(this.L, LUA_REGISTRYINDEX);

    this.hostNames = this.createTable();
    const weakKeys = this.createTable();
    this.setField(weakKeys, "__mode", "k");
    this.setMetatable(this.hostNames, weakKeys);

    this.errorHandlerRef = this.loadInternal(ERROR_HANDLER_LUA, "=error-handler", [this.hostNames]);
    this.indexRef = this.loadInternal("return function(t, k) return t[k] end", "=index");
    this.assignRef = this.loadInternal("return function(t, k, v) t[k] = v end", "=assign");
    const report = this.createFunction("report", (message, stack) => {
      this.unhandledListener?.(this.parseError(String(message), String(stack).replace(TRACEBACK_HEADER, ""), null));
    });
    const clock = this.createFunction("clock", () => performance.now());
    api.luaL_unref(this.L, LUA_REGISTRYINDEX, this.loadInternal(WOW_ENVIRONMENT_LUA, "=wow-environment", [report, clock]));
  }

  onUnhandledError(listener: (error: LuaError) => void): void {
    this.unhandledListener = listener;
  }

  run(source: string, chunkName: string, args: LuaValue[] = []): LuaCallResult {
    const foreign = this.rejectForeign(args);
    if (foreign) return foreign;
    const { api, L } = this;
    this.chunkNames.add(chunkName);
    const base = api.lua_gettop(L);
    api.lua_rawgeti(L, LUA_REGISTRYINDEX, this.errorHandlerRef);
    const status = api.luaL_loadbuffer(L, source, api.module.lengthBytesUTF8(source), `@${chunkName}`);
    if (status !== LuaReturn.Ok) {
      const error = this.parseError(api.lua_tolstring(L, -1, null), null, null);
      api.lua_settop(L, base);
      return { ok: false, values: [], error };
    }
    return this.protectedCall(base, args);
  }

  call(fn: LuaFunctionRef, args: LuaValue[] = []): LuaCallResult {
    const foreign = this.rejectForeign([fn, ...args]);
    if (foreign) return foreign;
    const { api, L } = this;
    const base = api.lua_gettop(L);
    api.lua_rawgeti(L, LUA_REGISTRYINDEX, this.errorHandlerRef);
    this.pushRef(L, fn);
    return this.protectedCall(base, args);
  }

  getGlobal(name: string): LuaValue {
    const { api, L } = this;
    api.lua_pushstring(L, name);
    api.lua_rawget(L, LUA_GLOBALSINDEX);
    return this.popValue(L);
  }

  setGlobal(name: string, value: LuaValue): void {
    const { api, L } = this;
    api.lua_pushstring(L, name);
    this.pushValue(L, value);
    api.lua_rawset(L, LUA_GLOBALSINDEX);
  }

  createTable(): LuaTableRef {
    this.api.lua_createtable(this.L, 0, 0);
    return this.popRef(this.L, "table");
  }

  getField(table: LuaTableRef, key: string | number): LuaValue {
    const { api, L } = this;
    this.pushRef(L, table);
    this.pushValue(L, key);
    api.lua_rawget(L, -2);
    const value = this.popValue(L);
    api.lua_settop(L, -2);
    return value;
  }

  setField(table: LuaTableRef, key: string | number, value: LuaValue): void {
    const { api, L } = this;
    this.pushRef(L, table);
    this.pushValue(L, key);
    this.pushValue(L, value);
    api.lua_rawset(L, -3);
    api.lua_settop(L, -2);
  }

  index(table: LuaTableRef, key: string | number): LuaCallResult {
    return this.callInternal(this.indexRef, [table, key]);
  }

  assign(table: LuaTableRef, key: string | number, value: LuaValue): LuaCallResult {
    return this.callInternal(this.assignRef, [table, key, value]);
  }

  createFunction(name: string, fn: HostFunction): LuaFunctionRef {
    const { api, L } = this;
    const id = this.nextHostId++;
    this.hostFunctions.set(id, fn);
    const userdata = api.lua_newuserdata(L, 4);
    api.module.setValue(userdata, id, "i32");
    api.lua_rawgeti(L, LUA_REGISTRYINDEX, this.hostMetatableRef);
    api.lua_setmetatable(L, -2);
    api.lua_pushcclosure(L, this.callTrampoline, 1);
    this.pushRef(L, this.hostNames);
    api.lua_pushvalue(L, -2);
    api.lua_pushstring(L, name);
    api.lua_rawset(L, -3);
    api.lua_settop(L, -2);
    return this.popRef(L, "function");
  }

  setMetatable(table: LuaTableRef, metatable: LuaTableRef): void {
    const { api, L } = this;
    this.pushRef(L, table);
    this.pushRef(L, metatable);
    api.lua_setmetatable(L, -2);
    api.lua_settop(L, -2);
  }

  close(): void {
    this.closed = true;
    this.api.lua_close(this.L);
    this.byPointer.clear();
  }

  private callInternal(ref: number, args: LuaValue[]): LuaCallResult {
    const foreign = this.rejectForeign(args);
    if (foreign) return foreign;
    const { api, L } = this;
    const base = api.lua_gettop(L);
    api.lua_rawgeti(L, LUA_REGISTRYINDEX, this.errorHandlerRef);
    api.lua_rawgeti(L, LUA_REGISTRYINDEX, ref);
    return this.protectedCall(base, args);
  }

  private loadInternal(source: string, chunkName: string, args: LuaValue[] = []): number {
    const { api, L } = this;
    api.luaL_loadbuffer(L, source, api.module.lengthBytesUTF8(source), chunkName);
    this.pushValues(L, args);
    api.lua_call(L, args.length, 1);
    return api.luaL_ref(L, LUA_REGISTRYINDEX);
  }

  private rejectForeign(values: LuaValue[]): LuaCallResult | null {
    for (const value of values) {
      if (value === null || typeof value !== "object" || this.refs.has(value)) continue;
      const message = `Lua ${value.kind} reference does not belong to this runtime`;
      return { ok: false, values: [], error: { message, file: null, line: null, call: null, stack: null } };
    }
    return null;
  }

  private protectedCall(base: number, args: LuaValue[]): LuaCallResult {
    const { api, L } = this;
    this.pushValues(L, args);
    const status = api.lua_pcall(L, args.length, LUA_MULTRET, base + 1);
    if (status !== LuaReturn.Ok) {
      const error = this.readError(L);
      api.lua_settop(L, base);
      return { ok: false, values: [], error };
    }
    const values: LuaValue[] = [];
    const top = api.lua_gettop(L);
    for (let index = base + 2; index <= top; index++) values.push(this.readValue(L, index));
    api.lua_settop(L, base);
    return { ok: true, values, error: null };
  }

  private readError(L: LuaState): LuaError {
    const { api } = this;
    if (api.lua_type(L, -1) !== LuaType.Table) return this.parseError(api.lua_tolstring(L, -1, null), null, null);
    api.lua_rawgeti(L, -1, 1);
    const message = api.lua_tolstring(L, -1, null);
    api.lua_rawgeti(L, -2, 2);
    const stack = api.lua_tolstring(L, -1, null).replace(TRACEBACK_HEADER, "");
    api.lua_rawgeti(L, -3, 3);
    const call = api.lua_type(L, -1) === LuaType.String ? api.lua_tolstring(L, -1, null) : null;
    api.lua_settop(L, -4);
    return this.parseError(message, stack, call);
  }

  private parseError(message: string, stack: string | null, call: string | null): LuaError {
    const match = POSITION.exec(message);
    if (!match) return { message, file: null, line: null, call, stack };
    return { message, file: this.resolveChunkName(match[1] ?? ""), line: Number(match[2]), call, stack };
  }

  private resolveChunkName(file: string): string {
    if (!file.startsWith("...")) return file;
    const tail = file.slice(3);
    for (const name of this.chunkNames) if (name.endsWith(tail)) return name;
    return file;
  }

  private invokeHost(L: LuaState): number {
    const { api } = this;
    try {
      const userdata = api.lua_touserdata(L, api.lua_upvalueindex(1));
      const fn = this.hostFunctions.get(api.module.getValue(userdata, "i32"));
      if (!fn) throw new Error("host function called after it was collected");
      const args: LuaValue[] = [];
      const top = api.lua_gettop(L);
      for (let index = 1; index <= top; index++) args.push(this.readValue(L, index));
      const result = fn(...args);
      if (result === undefined) return 0;
      const values = Array.isArray(result) ? result : [result];
      this.pushValues(L, values);
      return values.length;
    } catch (error) {
      api.luaL_where(L, 1);
      api.lua_pushstring(L, error instanceof Error ? error.message : String(error));
      api.lua_concat(L, 2);
      return api.lua_error(L);
    }
  }

  private collectHost(L: LuaState): number {
    const { api } = this;
    this.hostFunctions.delete(api.module.getValue(api.lua_touserdata(L, 1), "i32"));
    return 0;
  }

  private release(registration: Registration): void {
    if (this.closed) return;
    this.api.luaL_unref(this.L, LUA_REGISTRYINDEX, registration.ref);
    if (this.byPointer.get(registration.pointer) === registration.weak) this.byPointer.delete(registration.pointer);
  }

  private pushValues(L: LuaState, values: LuaValue[]): void {
    this.api.lua_checkstack(L, values.length);
    for (const value of values) this.pushValue(L, value);
  }

  private pushValue(L: LuaState, value: LuaValue): void {
    const { api } = this;
    if (value === null) api.lua_pushnil(L);
    else if (typeof value === "boolean") api.lua_pushboolean(L, value ? 1 : 0);
    else if (typeof value === "number") api.lua_pushnumber(L, value);
    else if (typeof value === "string") api.lua_pushlstring(L, value, api.module.lengthBytesUTF8(value));
    else this.pushRef(L, value);
  }

  private pushRef(L: LuaState, value: LuaRef): void {
    const ref = this.refs.get(value);
    if (ref === undefined) throw new Error(`Lua ${value.kind} reference does not belong to this runtime`);
    this.api.lua_rawgeti(L, LUA_REGISTRYINDEX, ref);
  }

  private popValue(L: LuaState): LuaValue {
    const value = this.readValue(L, -1);
    this.api.lua_settop(L, -2);
    return value;
  }

  private popRef<K extends LuaRef["kind"]>(L: LuaState, kind: K): Extract<LuaRef, { kind: K }>;
  private popRef(L: LuaState, kind: LuaRef["kind"]): LuaRef {
    const value = this.toRef(L, -1, kind);
    this.api.lua_settop(L, -2);
    return value;
  }

  private readValue(L: LuaState, index: number): LuaValue {
    const { api } = this;
    switch (api.lua_type(L, index)) {
      case LuaType.Boolean:
        return api.lua_toboolean(L, index) !== 0;
      case LuaType.Number:
        return api.lua_tonumber(L, index);
      case LuaType.String:
        return api.lua_tolstring(L, index, null);
      case LuaType.Table:
        return this.toRef(L, index, "table");
      case LuaType.Function:
        return this.toRef(L, index, "function");
      default:
        return null;
    }
  }

  private toRef(L: LuaState, index: number, kind: LuaRef["kind"]): LuaRef {
    const { api } = this;
    const pointer = api.lua_topointer(L, index);
    const existing = this.byPointer.get(pointer)?.deref();
    if (existing) return existing;
    api.lua_pushvalue(L, index);
    const ref = api.luaL_ref(L, LUA_REGISTRYINDEX);
    const handle: LuaRef = kind === "table" ? { kind: "table" } : { kind: "function" };
    const weak = new WeakRef(handle);
    this.refs.set(handle, ref);
    this.byPointer.set(pointer, weak);
    this.finalizer.register(handle, { pointer, ref, weak });
    return handle;
  }
}
