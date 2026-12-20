/**
 * Lua source run once in every new runtime. It adds the pure Lua-level
 * globals the WoW client adds on top of stock Lua 5.1 and removes the
 * libraries the client does not expose.
 */
export const WOW_ENVIRONMENT_LUA = `
local _G = _G
local string, table, math, os, debug = string, table, math, os, debug
local error, select, tostring, type, unpack, next, xpcall = error, select, tostring, type, unpack, next, xpcall
local strfind, strsub, gsub = string.find, string.sub, string.gsub
local floor = math.floor

local function escapeset(chars)
  return "[" .. gsub(chars, "[%]%^%-%%]", "%%%0") .. "]"
end

local function strsplit(delimiter, subject, pieces)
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

string.split = strsplit
string.join = strjoin
string.trim = strtrim
table.wipe = wipe

_G.strsplit = strsplit
_G.strjoin = strjoin
_G.strconcat = strconcat
_G.strtrim = strtrim
_G.tostringall = tostringall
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

local function both(x, y) return x == 1 and y == 1 end
local function either(x, y) return x == 1 or y == 1 end
local function differ(x, y) return x ~= y end

_G.bit = {
  band = function(a, b) return bitwise(a, b, both) end,
  bor = function(a, b) return bitwise(a, b, either) end,
  bxor = function(a, b) return bitwise(a, b, differ) end,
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

local traceback = debug.traceback
_G.debugstack = function(start)
  return (gsub(traceback("", (start or 1) + 1), "^\\nstack traceback:\\n", ""))
end

local errorhandler = function(message)
  return message
end

_G.geterrorhandler = function()
  return errorhandler
end

_G.seterrorhandler = function(handler)
  if type(handler) ~= "function" then
    error("Usage: seterrorhandler(errfunc)", 2)
  end
  errorhandler = handler
end

local function callerrorhandler(message)
  return errorhandler(message)
end

local function dropstatus(ok, ...)
  if ok then
    return ...
  end
end

_G.securecall = function(fn, ...)
  if type(fn) == "string" then
    fn = _G[fn]
  end
  local count, args = select("#", ...), { ... }
  return dropstatus(xpcall(function() return fn(unpack(args, 1, count)) end, callerrorhandler))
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

_G.io = nil
_G.package = nil
_G.require = nil
_G.module = nil
_G.dofile = nil
_G.loadfile = nil
`;
