--- The colour APIs the client implements in C: `C_ClassColor`,
--- `C_ColorOverrides` without overrides, and the colour-code helpers of
--- `C_ColorUtil`.

C_ClassColor = {}

function C_ClassColor.GetClassColor(class)
  return RAID_CLASS_COLORS[class]
end

local QUALITY_HEX = {
  [0] = "ff9d9d9d",
  [1] = "ffffffff",
  [2] = "ff1eff00",
  [3] = "ff0070dd",
  [4] = "ffa335ee",
  [5] = "ffff8000",
  [6] = "ffe6cc80",
  [7] = "ff00ccff",
  [8] = "ff00ccff",
}

C_ColorOverrides = {}

function C_ColorOverrides.GetDefaultColorForQuality(quality)
  local r, g, b = strmatch(QUALITY_HEX[quality], "^ff(%x%x)(%x%x)(%x%x)$")
  return CreateColor(tonumber(r, 16) / 255, tonumber(g, 16) / 255, tonumber(b, 16) / 255, 1)
end

C_ColorOverrides.GetColorForQuality = C_ColorOverrides.GetDefaultColorForQuality

C_ColorUtil = {}

function C_ColorUtil.GenerateTextColorCode(color)
  return format("ff%02x%02x%02x", floor(color.r * 255 + 0.5), floor(color.g * 255 + 0.5), floor(color.b * 255 + 0.5))
end

function C_ColorUtil.WrapTextInColorCode(text, hex)
  return "|c" .. hex .. text .. "|r"
end

function C_ColorUtil.WrapTextInColor(text, color)
  return C_ColorUtil.WrapTextInColorCode(text, C_ColorUtil.GenerateTextColorCode(color))
end
