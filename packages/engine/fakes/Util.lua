--- The table, mixin, math and number-formatting helpers the client's shared
--- Lua defines for every addon.

function nop() end

function Mixin(object, ...)
  for index = 1, select("#", ...) do
    for key, value in pairs((select(index, ...))) do
      object[key] = value
    end
  end
  return object
end

function CreateFromMixins(...)
  return Mixin({}, ...)
end

function CreateAndInitFromMixin(mixin, ...)
  local object = CreateFromMixins(mixin)
  object:Init(...)
  return object
end

function GenerateClosure(fn, ...)
  local count, bound = select("#", ...), { ... }
  return function(...)
    local args = { unpack(bound, 1, count) }
    local extra = select("#", ...)
    for index = 1, extra do
      args[count + index] = (select(index, ...))
    end
    return fn(unpack(args, 1, count + extra))
  end
end

function CopyTable(source, shallow)
  local copy = {}
  for key, value in pairs(source) do
    if type(value) == "table" and not shallow then
      copy[key] = CopyTable(value)
    else
      copy[key] = value
    end
  end
  return copy
end

function tContains(list, item)
  return tIndexOf(list, item) ~= nil
end

function tIndexOf(list, item)
  for index, value in ipairs(list) do
    if value == item then
      return index
    end
  end
  return nil
end

function tInvert(source)
  local inverted = {}
  for key, value in pairs(source) do
    inverted[value] = key
  end
  return inverted
end

function GetKeysArray(source)
  local keys = {}
  for key in pairs(source) do
    keys[#keys + 1] = key
  end
  return keys
end

function Clamp(value, low, high)
  return min(max(value, low), high)
end

function Saturate(value)
  return Clamp(value, 0, 1)
end

function Lerp(from, to, amount)
  return from + (to - from) * amount
end

function Round(value)
  if value < 0 then
    return ceil(value - 0.5)
  end
  return floor(value + 0.5)
end

Vector2DMixin = {}

function Vector2DMixin:GetXY()
  return self.x, self.y
end

function Vector2DMixin:SetXY(x, y)
  self.x, self.y = x, y
end

function CreateVector2D(x, y)
  local vector = CreateFromMixins(Vector2DMixin)
  vector:SetXY(x, y)
  return vector
end

function BreakUpLargeNumbers(value)
  local whole, fraction = strmatch(format("%.2f", value), "^(%-?%d+)(%.%d+)$")
  local grouped = gsub(strrev(gsub(strrev(whole), "(%d%d%d)", "%1,")), "^(%-?),", "%1")
  if value == floor(value) or abs(value) >= 1000 then
    return grouped
  end
  return grouped .. fraction
end

FormatLargeNumber = BreakUpLargeNumbers

function AbbreviateNumbers(value)
  if value >= 1000000000 then
    return format("%.1fB", value / 1000000000)
  elseif value >= 1000000 then
    return format("%.1fM", value / 1000000)
  elseif value >= 1000 then
    return format("%.1fK", value / 1000)
  end
  return tostring(value)
end

AbbreviateLargeNumbers = AbbreviateNumbers

function SecondsToTime(seconds, noSeconds)
  local parts = {}
  local days, hours, minutes = floor(seconds / 86400), floor(seconds / 3600) % 24, floor(seconds / 60) % 60
  if days > 0 then
    parts[#parts + 1] = days .. " Day"
  end
  if hours > 0 then
    parts[#parts + 1] = hours .. " Hr"
  end
  if minutes > 0 then
    parts[#parts + 1] = minutes .. " Min"
  end
  if not noSeconds and floor(seconds) % 60 > 0 then
    parts[#parts + 1] = floor(seconds) % 60 .. " Sec"
  end
  return table.concat(parts, " ")
end

function CreateAtlasMarkup(atlas, height, width, offsetX, offsetY)
  return format("|A:%s:%d:%d:%d:%d|a", atlas, height or 0, width or 0, offsetX or 0, offsetY or 0)
end

function CreateTextureMarkup(file, fileWidth, fileHeight, width, height, left, right, top, bottom, offsetX, offsetY)
  return format("|T%s:%d:%d:%d:%d:%d:%d:%d:%d:%d:%d|t", file, height, width, offsetX or 0, offsetY or 0, fileWidth, fileHeight, left * fileWidth, right * fileWidth, top * fileHeight, bottom * fileHeight)
end

function CreateSimpleTextureMarkup(file, width, height, offsetX, offsetY)
  return format("|T%s:%d:%d:%d:%d|t", file, height or width, width, offsetX or 0, offsetY or 0)
end
