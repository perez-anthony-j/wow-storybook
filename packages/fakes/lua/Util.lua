--- The helpers the client implements in C for every addon: `Mixin`,
--- `CreateFromMixins` and the large-number formatters.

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

function BreakUpLargeNumbers(value)
  local whole, fraction = strmatch(format("%.2f", value), "^(%-?%d+)(%.%d+)$")
  local grouped = gsub(strrev(gsub(strrev(whole), "(%d%d%d)", "%1,")), "^(%-?),", "%1")
  if value == floor(value) or abs(value) >= 1000 then
    return grouped
  end
  return grouped .. fraction
end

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
