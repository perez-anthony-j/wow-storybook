import type { LuaTableRef } from "@wow-storybook/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLuaRuntime, type LuaError, type WowLuaRuntime } from "../src/lua/index.ts";

let lua: WowLuaRuntime;

beforeEach(async () => {
  lua = await createLuaRuntime();
});

afterEach(() => {
  lua.close();
  vi.restoreAllMocks();
});

function values(source: string): unknown[] {
  const result = lua.run(source, "Test.lua");
  expect(result.error).toBeNull();
  return result.values;
}

describe("Lua 5.1 runtime", () => {
  it("is Lua 5.1 with setfenv, getfenv, unpack and loadstring", () => {
    expect(values("return _VERSION, type(setfenv), type(getfenv), type(unpack), type(loadstring)")).toEqual([
      "Lua 5.1",
      "function",
      "function",
      "function",
      "function",
    ]);
    expect(values("local env = { x = 1 }; local f = loadstring('return x'); setfenv(f, env); return f()")).toEqual([1]);
    expect(values("return unpack({ 1, 2, 3 })")).toEqual([1, 2, 3]);
  });

  it("passes args to the chunk as varargs", () => {
    const ns = lua.createTable();
    const result = lua.run("local addonName, ns = ...; ns.name = addonName; return select('#', ...)", "MyAddon/Core.lua", [
      "MyAddon",
      ns,
    ]);
    expect(result.values).toEqual([2]);
    expect(lua.getField(ns, "name")).toBe("MyAddon");
  });

  it("reports a runtime error with chunk name, line and traceback", () => {
    const result = lua.run("local x = 1\nlocal t = nil\nreturn t.field", "Interface/AddOns/MyAddon/Core.lua");
    expect(result.ok).toBe(false);
    expect(result.error).toMatchObject({
      message: "Interface/AddOns/MyAddon/Core.lua:3: attempt to index local 't' (a nil value)",
      file: "Interface/AddOns/MyAddon/Core.lua",
      line: 3,
    });
    expect(result.error?.stack).toContain("Interface/AddOns/MyAddon/Core.lua:3: in main chunk");
  });

  it("reports a syntax error with chunk name and line", () => {
    const result = lua.run("local a = 1\nlocal = 2", "Broken.lua");
    expect(result.error).toMatchObject({ file: "Broken.lua", line: 2, stack: null });
    expect(result.error?.message).toMatch(/^Broken\.lua:2: /);
  });

  it("resolves a truncated chunk name back to the full name", () => {
    const name = "Interface/AddOns/SomeLongAddonName/Libs/AceGUI-3.0/widgets/Widget.lua";
    const result = lua.run("error('bad')", name);
    expect(result.error?.message).toMatch(/^\.\.\..*Widget\.lua:1: bad$/);
    expect(result.error?.file).toBe(name);
  });

  it("calls a host function and lets pcall catch its error at the Lua call site", () => {
    lua.setGlobal(
      "Add",
      lua.createFunction("Add", (a, b) => (typeof a === "number" && typeof b === "number" ? a + b : null)),
    );
    lua.setGlobal(
      "Explode",
      lua.createFunction("Explode", () => {
        throw new Error("host failure");
      }),
    );
    expect(values("return Add(2, 3)")).toEqual([5]);
    expect(values("local ok, err = pcall(function()\n  Explode()\nend)\nreturn ok, err")).toEqual([
      false,
      "Test.lua:2: host failure",
    ]);
  });

  it("records the host function name as the failing call", () => {
    lua.setGlobal(
      "SetPoint",
      lua.createFunction("SetPoint", () => {
        throw new Error("Invalid anchor");
      }),
    );
    const result = lua.run("local x = 1\nSetPoint('NOWHERE')", "Frame.lua");
    expect(result.error).toMatchObject({ message: "Frame.lua:2: Invalid anchor", file: "Frame.lua", line: 2, call: "SetPoint" });
  });

  it("keeps table and function identity across round trips", () => {
    const table = lua.createTable();
    lua.setGlobal("Shared", table);
    expect(lua.getGlobal("Shared")).toBe(table);
    const [first, second] = values("Other = {}; return Other, Other");
    expect(first).toBe(second);
    expect(lua.getGlobal("Other")).toBe(first);
    const fn = lua.createFunction("Noop", () => undefined);
    lua.setGlobal("Noop", fn);
    expect(lua.getGlobal("Noop")).toBe(fn);
    expect(values("return Shared == ...")).toEqual([false]);
    expect(lua.run("return Shared == select(1, ...)", "Test.lua", [table]).values).toEqual([true]);
  });

  it("calls a Lua function from the host", () => {
    const [fn] = lua.run("return function(a, b) return a .. b, nil, 3 end", "Test.lua").values;
    if (typeof fn !== "object" || fn?.kind !== "function") throw new Error("expected a function");
    expect(lua.call(fn, ["x", "y"])).toEqual({ ok: true, values: ["xy", null, 3], error: null });
  });

  it("applies a metatable from the host", () => {
    const table = lua.createTable();
    const meta = lua.createTable();
    const fallback = lua.createTable();
    lua.setField(fallback, "answer", 42);
    lua.setField(meta, "__index", fallback);
    lua.setMetatable(table, meta);
    expect(lua.run("local t = ...; return t.answer", "Test.lua", [table]).values).toEqual([42]);
    expect(lua.getField(table, "answer")).toBeNull();
  });

  it("runs a hooksecurefunc hook after the original and keeps its returns", () => {
    expect(
      values(`
        local order = {}
        function Target(a) order[#order + 1] = "original:" .. a; return a * 2, "second" end
        hooksecurefunc("Target", function(a) order[#order + 1] = "hook:" .. a end)
        local holder = { Method = function(self, v) order[#order + 1] = "method:" .. v end }
        hooksecurefunc(holder, "Method", function(self, v) order[#order + 1] = "methodhook:" .. v end)
        local doubled, second = Target(4)
        holder:Method("m")
        return table.concat(order, ","), doubled, second
      `),
    ).toEqual(["original:4,hook:4,method:m,methodhook:m", 8, "second"]);
  });

  it("removes the libraries the client removes", () => {
    expect(
      values("return io, require, package, dofile, loadfile, module, os.execute, os.exit, type(os.time), type(os.date)"),
    ).toEqual([null, null, null, null, null, null, null, null, "function", "function"]);
  });

  it("splits strings like the client's strsplit", () => {
    expect(values('return strsplit(",", "a,b,,c")')).toEqual(["a", "b", "", "c"]);
    expect(values('return strsplit(" ", "one two three", 2)')).toEqual(["one", "two three"]);
    expect(values('return strsplit(",;", "a;b,c")')).toEqual(["a", "b", "c"]);
    expect(values('return strsplit("-", "nodelim")')).toEqual(["nodelim"]);
    expect(values('return strsplit(".", "a.b")')).toEqual(["a", "b"]);
  });

  it("wipes a table in place and returns it", () => {
    expect(
      values("local t = { 1, 2, x = 3 }; local same = wipe(t); return same == t, next(t), table.wipe == wipe"),
    ).toEqual([true, null, true]);
  });

  it("provides the client's string, math and bit helpers", () => {
    expect(values('return strtrim("  hi \\n"), strjoin("-", "a", "b", 1), format("%d", 3.9), floor(2.5), max(1, 5)')).toEqual([
      "hi",
      "a-b-1",
      "3",
      2,
      5,
    ]);
    expect(values("return bit.band(12, 10), bit.bor(12, 10), bit.bxor(12, 10), bit.bnot(0), bit.lshift(1, 4), bit.rshift(256, 4)")).toEqual([
      8, 14, 6, 4294967295, 16, 16,
    ]);
    expect(values("return issecurevariable('x'), type(securecall), type(debugstack())")).toEqual([true, "function", "string"]);
  });

  it("routes securecall errors to the error handler and continues", () => {
    expect(
      values(`
        local seen
        seterrorhandler(function(message) seen = message end)
        local result = securecall(function(a) error("inner " .. a) end, "x")
        return result, seen
      `),
    ).toEqual([null, "Test.lua:4: inner x"]);
  });

  it("reads table[key] through __index", () => {
    const [proxy] = values("return setmetatable({}, { __index = function(_, key) return key .. '!' end })");
    expect(lua.index(proxy as LuaTableRef, "name")).toEqual({ ok: true, values: ["name!"], error: null });
  });

  it("writes table[key] through __newindex", () => {
    const [proxy] = values("seen = {}; return setmetatable({}, { __newindex = function(_, key, value) seen[key] = value end })");
    const result = lua.assign(proxy as LuaTableRef, "width", 40);
    expect(result.ok).toBe(true);
    expect(values("return seen.width")).toEqual([40]);
    expect(lua.getField(proxy as LuaTableRef, "width")).toBeNull();
  });

  it("returns an error raised inside __index", () => {
    const [proxy] = values("return setmetatable({}, { __index = function() error('no such key') end })");
    const result = lua.index(proxy as LuaTableRef, "x");
    expect(result.ok).toBe(false);
    expect(result.values).toEqual([]);
    expect(result.error?.message).toContain("no such key");
  });

  it("turns host function return failures into Lua errors and keeps the state usable", async () => {
    const other = await createLuaRuntime();
    const foreign = other.createTable();
    lua.setGlobal("Foreign", lua.createFunction("Foreign", () => foreign));
    for (let attempt = 0; attempt < 150; attempt++) {
      expect(lua.run("local x = 1\nForeign()", "Bad.lua").error).toEqual({
        message: "Bad.lua:2: Lua table reference does not belong to this runtime",
        file: "Bad.lua",
        line: 2,
        call: "Foreign",
        stack: expect.stringContaining("Bad.lua:2: in main chunk"),
      });
      expect(values("return pcall(Foreign)")).toEqual([false, "Lua table reference does not belong to this runtime"]);
    }
    expect(values("return 1 + 1")).toEqual([2]);
    other.close();
  });

  it("returns foreign references passed by the host as errors without leaving stack slots", async () => {
    const other = await createLuaRuntime();
    const foreignTable = other.createTable();
    const [foreignFn] = other.run("return function() end", "Other.lua").values;
    if (typeof foreignFn !== "object" || foreignFn?.kind !== "function") throw new Error("expected a function");
    const tableError = {
      ok: false,
      values: [],
      error: { message: "Lua table reference does not belong to this runtime", file: null, line: null, call: null, stack: null },
    };
    expect(lua.call(foreignFn)).toEqual({
      ok: false,
      values: [],
      error: { message: "Lua function reference does not belong to this runtime", file: null, line: null, call: null, stack: null },
    });
    expect(lua.run("return ...", "Test.lua", [foreignTable])).toEqual(tableError);
    const local = lua.createTable();
    expect(lua.assign(local, "x", foreignTable)).toEqual(tableError);
    expect(lua.index(foreignTable, "x")).toEqual(tableError);
    expect(values("return select('#', ...)")).toEqual([0]);
    expect(lua.run("local a, b = ...; return b", "Test.lua", [1, 2]).values).toEqual([2]);
    other.close();
  });

  it("names a host function in the failing call even when called through another name", () => {
    lua.setGlobal(
      "SetPoint",
      lua.createFunction("SetPoint", () => {
        throw new Error("Invalid anchor");
      }),
    );
    expect(lua.run("local anchor = SetPoint\nanchor()", "Frame.lua").error?.call).toBe("SetPoint");
  });

  it("passes extra xpcall arguments to the called function", () => {
    expect(values("return xpcall(function(a, b) return a, b end, print, 5, 6)")).toEqual([true, 5, 6]);
    expect(values("return xpcall(function(...) return select('#', ...) end, print, nil, nil)")).toEqual([true, 2]);
    expect(values("return xpcall(function() error('x', 0) end, function(m) return 'handled ' .. m end)")).toEqual([
      false,
      "handled x",
    ]);
  });

  it("reports errors reaching the default error handler to the host", () => {
    const seen: LuaError[] = [];
    lua.onUnhandledError((error) => seen.push(error));
    expect(values("local r = securecall(function() error('boom') end)\nreturn r, geterrorhandler() ~= nil")).toEqual([null, true]);
    expect(seen).toEqual([
      {
        message: "Test.lua:1: boom",
        file: "Test.lua",
        line: 1,
        call: null,
        stack: expect.stringContaining("Test.lua:1: in function"),
      },
    ]);
    values("local default = geterrorhandler()\nseterrorhandler(function() end)\nsecurecall(error, 'quiet')\nseterrorhandler(default)\nsecurecallfunction(error, 'loud', 0)");
    expect(seen.map((error) => error.message)).toEqual(["Test.lua:1: boom", "loud"]);
  });

  it("answers the calling function's environment and the global one", () => {
    expect(values("local env = setmetatable({ marker = 1 }, { __index = _G })\nlocal f = setfenv(function() local current = GetCurrentEnvironment() return current end, env)\nreturn f().marker, GetCurrentEnvironment() == _G, GetGlobalEnvironment() == _G")).toEqual([1, true, true]);
  });

  it("wraps a function in a secure delegate that passes arguments and returns and routes errors to the error handler", () => {
    const seen: string[] = [];
    lua.onUnhandledError((error) => seen.push(error.message));
    expect(values("local add = CreateSecureDelegate(function(a, b) return a + b end)\nlocal fail = CreateSecureDelegate(function() error('delegate broke', 0) end)\nreturn add(2, 3), select('#', fail())")).toEqual([5, 0]);
    expect(seen).toEqual(["delegate broke"]);
  });

  it("runs each entry of secureexecuterange through the error handler and continues", () => {
    const seen: string[] = [];
    lua.onUnhandledError((error) => seen.push(error.message));
    expect(
      values(`
        local out = {}
        secureexecuterange({ "a", "b", "c" }, function(key, value, suffix)
          if value == "b" then error("bad " .. value, 0) end
          out[key] = value .. suffix
        end, "!")
        return out[1], out[2], out[3]
      `),
    ).toEqual(["a!", null, "c!"]);
    expect(seen).toEqual(["bad b"]);
  });

  it("provides variadic band, bor and bxor and bit.mod", () => {
    expect(values("return bit.bor(1, 2, 4), bit.band(7), bit.band(15, 7, 3), bit.bxor(1, 3, 4), bit.mod(17, 5)")).toEqual([
      7, 7, 3, 6, 2,
    ]);
  });

  it("handles an empty delimiter or trim set", () => {
    expect(values('return strsplit("", "a,b")')).toEqual(["a,b"]);
    expect(values('return strtrim("  x  ", "")')).toEqual(["  x  "]);
    expect(values('return strtrim("xxhixx", "x")')).toEqual(["hi"]);
  });

  it("provides the client's string helpers for tables and UTF-8", () => {
    expect(values('local t = strsplittable(",", "a,b,c", 2); return #t, t[1], t[2]')).toEqual([2, "a", "b,c"]);
    expect(values('return strlenutf8("héllo"), strlen("héllo")')).toEqual([5, 6]);
    expect(values('return strcmputf8i("ABC", "abc"), strcmputf8i("a", "B"), strcmputf8i("b", "A")')).toEqual([0, -1, 1]);
  });

  it("reads GetTime, GetTimePreciseSec and debugprofilestop from the host clock", () => {
    vi.spyOn(performance, "now").mockReturnValue(12345.678);
    expect(values("return GetTime(), GetTimePreciseSec(), debugprofilestop()")).toEqual([12.345, 12.345678, 12345.678]);
  });

  it("provides the client's security and debug globals and hides the debug library", () => {
    expect(values("return issecure(), forceinsecure(), type(fastrandom(1, 3)), debug")).toEqual([true, null, "number", null]);
    expect(values("return select('#', scrub(1, {}, 'a', print, true, nil)), scrub(1, {}, 'a', print, true, nil)")).toEqual([
      6, 1, null, "a", null, true, null,
    ]);
    expect(values("local function f(a, b) local c = 'x'; local s = debuglocals(1); return s end\nreturn f(1, nil)")).toEqual([
      'a = 1\nb = nil\nc = "x"',
    ]);
  });

  it("formats dates in the host's local time zone", () => {
    const epoch = new Date(0);
    const pad = (n: number) => String(n).padStart(2, "0");
    expect(values("return date('%Y-%m-%d %H:%M', 0), date('!%Y-%m-%d %H:%M', 0)")).toEqual([
      `${epoch.getFullYear()}-${pad(epoch.getMonth() + 1)}-${pad(epoch.getDate())} ${pad(epoch.getHours())}:${pad(epoch.getMinutes())}`,
      "1970-01-01 00:00",
    ]);
  });
});
