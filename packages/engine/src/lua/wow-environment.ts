/**
 * Lua source run once in every new runtime, called with two host functions:
 * `report(message, stack)`, which receives errors reaching the default error
 * handler, and `clock()`, which returns milliseconds. It adds the Lua-level
 * globals the WoW client adds on top of stock Lua 5.1 and removes the
 * libraries the client does not expose.
 */
export const WOW_ENVIRONMENT_LUA = `
local report, clock = ...
local _G = _G
local string, table, math, os = string, table, math, os
local error, select, tostring, type, unpack, next, pairs = error, select, tostring, type, unpack, next, pairs
local stockxpcall = xpcall
local strfind, strsub, gsub, strlower, format = string.find, string.sub, string.gsub, string.lower, string.format
local floor = math.floor
local traceback, getlocal = debug.traceback, debug.getlocal

local function escapeset(chars)
  return "[" .. gsub(chars, "[%]%^%-%%]", "%%%0") .. "]"
end

local function strsplit(delimiter, subject, pieces)
  if delimiter == "" then
    return subject
  end
  local pattern = escapeset(delimiter)
  local results, count, start = {}, 0, 1
  while not pieces or count < pieces - 1 do
    local first, last = strfind(subject, pattern, start)
    if not first then
      break
    end
    count = count + 1
    results[count] = strsub(subject, start, first - 1)
    start = last + 1
  end
  count = count + 1
  results[count] = strsub(subject, start)
  return unpack(results, 1, count)
end

local function strjoin(delimiter, ...)
  return table.concat({ ... }, delimiter)
end

local function strconcat(...)
  return table.concat({ ... })
end

local function strtrim(subject, chars)
  if chars == "" then
    return subject
  end
  local set = escapeset(chars or " \\t\\r\\n")
  return (gsub(gsub(subject, "^" .. set .. "+", ""), set .. "+$", ""))
end

local function tostringall(...)
  local count, values = select("#", ...), { ... }
  for i = 1, count do
    values[i] = tostring(values[i])
  end
  return unpack(values, 1, count)
end

local function wipe(t)
  for key in next, t do
    t[key] = nil
  end
  return t
end

local function strsplittable(delimiter, subject, pieces)
  return { strsplit(delimiter, subject, pieces) }
end

local function strlenutf8(subject)
  local _, count = gsub(subject, "[^\\128-\\191]", "")
  return count
end

local function strcmputf8i(a, b)
  a, b = strlower(a), strlower(b)
  if a < b then
    return -1
  elseif a > b then
    return 1
  end
  return 0
end

string.split = strsplit
string.join = strjoin
string.trim = strtrim
table.wipe = wipe

_G.strsplit = strsplit
_G.strjoin = strjoin
_G.strconcat = strconcat
_G.strtrim = strtrim
_G.tostringall = tostringall
_G.strsplittable = strsplittable
_G.strlenutf8 = strlenutf8
_G.strcmputf8i = strcmputf8i
_G.strbyte = string.byte
_G.strchar = string.char
_G.strfind = string.find
_G.strlen = string.len
_G.strlower = string.lower
_G.strmatch = string.match
_G.strrep = string.rep
_G.strrev = string.reverse
_G.strsub = string.sub
_G.strupper = string.upper
_G.format = string.format
_G.gsub = string.gsub
_G.gmatch = string.gmatch

_G.wipe = wipe
_G.tinsert = table.insert
_G.tremove = table.remove
_G.sort = table.sort
_G.getn = table.getn
_G.foreach = table.foreach
_G.foreachi = table.foreachi

_G.abs = math.abs
_G.ceil = math.ceil
_G.floor = math.floor
_G.max = math.max
_G.min = math.min
_G.mod = math.fmod
_G.sqrt = math.sqrt
_G.exp = math.exp
_G.log = math.log
_G.log10 = math.log10
_G.frexp = math.frexp
_G.ldexp = math.ldexp
_G.random = math.random
_G.fastrandom = math.random
_G.deg = math.deg
_G.rad = math.rad

local rad, deg = math.rad, math.deg
local msin, mcos, mtan, masin, macos, matan, matan2 = math.sin, math.cos, math.tan, math.asin, math.acos, math.atan, math.atan2
_G.sin = function(degrees) return msin(rad(degrees)) end
_G.cos = function(degrees) return mcos(rad(degrees)) end
_G.tan = function(degrees) return mtan(rad(degrees)) end
_G.asin = function(x) return deg(masin(x)) end
_G.acos = function(x) return deg(macos(x)) end
_G.atan = function(x) return deg(matan(x)) end
_G.atan2 = function(y, x) return deg(matan2(y, x)) end

local TWO32 = 4294967296

local function u32(x)
  return floor(x) % TWO32
end

local function bitwise(a, b, combine)
  a, b = u32(a), u32(b)
  local result, place = 0, 1
  for _ = 1, 32 do
    local x, y = a % 2, b % 2
    if combine(x, y) then
      result = result + place
    end
    a, b, place = (a - x) / 2, (b - y) / 2, place * 2
  end
  return result
end

local function fold(combine, a, ...)
  local result = u32(a)
  for i = 1, select("#", ...) do
    result = bitwise(result, (select(i, ...)), combine)
  end
  return result
end

local function both(x, y) return x == 1 and y == 1 end
local function either(x, y) return x == 1 or y == 1 end
local function differ(x, y) return x ~= y end

_G.bit = {
  band = function(...) return fold(both, ...) end,
  bor = function(...) return fold(either, ...) end,
  bxor = function(...) return fold(differ, ...) end,
  mod = function(a, b) return u32(a) % u32(b) end,
  bnot = function(a) return TWO32 - 1 - u32(a) end,
  lshift = function(a, n) return u32(a) * 2 ^ n % TWO32 end,
  rshift = function(a, n) return floor(u32(a) / 2 ^ n) end,
  arshift = function(a, n)
    local signed = u32(a)
    if signed >= TWO32 / 2 then
      signed = signed - TWO32
    end
    return u32(signed / 2 ^ n)
  end,
}

_G.time = os.time
_G.date = os.date
_G.difftime = os.difftime
_G.os = { time = os.time, date = os.date, clock = os.clock, difftime = os.difftime }

_G.GetTime = function()
  return floor(clock()) / 1000
end

_G.GetTimePreciseSec = function()
  return clock() / 1000
end

_G.debugprofilestop = clock

_G.debugstack = function(start)
  return (gsub(traceback("", (start or 1) + 1), "^\\nstack traceback:\\n", ""))
end

_G.debuglocals = function(level)
  local lines, index = {}, 1
  while true do
    local name, value = getlocal((level or 1) + 1, index)
    if not name then
      break
    end
    lines[index] = name .. " = " .. (type(value) == "string" and format("%q", value) or tostring(value))
    index = index + 1
  end
  return table.concat(lines, "\\n")
end

local function xpcall(fn, handler, ...)
  local count, args = select("#", ...), { ... }
  return stockxpcall(function() return fn(unpack(args, 1, count)) end, handler)
end

_G.xpcall = xpcall

local function defaulterrorhandler(message)
  report(tostring(message), traceback("", 2))
end

local errorhandler = defaulterrorhandler

_G.geterrorhandler = function()
  return errorhandler
end

_G.seterrorhandler = function(handler)
  if type(handler) ~= "function" then
    error("Usage: seterrorhandler(errfunc)", 2)
  end
  errorhandler = handler
end

local function dropstatus(ok, ...)
  if ok then
    return ...
  end
end

local function securecallfunction(fn, ...)
  return dropstatus(xpcall(fn, errorhandler, ...))
end

_G.securecallfunction = securecallfunction

_G.securecall = function(fn, ...)
  if type(fn) == "string" then
    fn = _G[fn]
  end
  return securecallfunction(fn, ...)
end

_G.secureexecuterange = function(t, fn, ...)
  for key, value in pairs(t) do
    securecallfunction(fn, key, value, ...)
  end
end

local function posthook(hook, count, args, ...)
  hook(unpack(args, 1, count))
  return ...
end

_G.hooksecurefunc = function(target, name, hook)
  if type(target) ~= "table" then
    target, name, hook = _G, target, name
  end
  local original = target[name]
  if type(original) ~= "function" then
    error("hooksecurefunc(): " .. tostring(name) .. " is not a function", 2)
  end
  target[name] = function(...)
    return posthook(hook, select("#", ...), { ... }, original(...))
  end
end

_G.issecurevariable = function()
  return true, nil
end

_G.issecure = function()
  return true
end

_G.forceinsecure = function() end

_G.CreateSecureDelegate = function(fn)
  return function(...)
    return securecallfunction(fn, ...)
  end
end

_G.GetCurrentEnvironment = function()
  return getfenv(2)
end

_G.GetGlobalEnvironment = function()
  return _G
end

_G.scrub = function(...)
  local count, values = select("#", ...), { ... }
  for i = 1, count do
    local kind = type(values[i])
    if kind == "table" or kind == "function" or kind == "userdata" or kind == "thread" then
      values[i] = nil
    end
  end
  return unpack(values, 1, count)
end

_G.io = nil
_G.package = nil
_G.require = nil
_G.module = nil
_G.dofile = nil
_G.loadfile = nil
_G.debug = nil
`;
