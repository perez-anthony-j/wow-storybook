--- Colour objects and the colour tables built from them: `CreateColor` and
--- `ColorMixin`, the font colours, `RAID_CLASS_COLORS`, `ITEM_QUALITY_COLORS`
--- and `C_ClassColor`.

ColorMixin = {}

function ColorMixin:GetRGB()
  return self.r, self.g, self.b
end

function ColorMixin:GetRGBA()
  return self.r, self.g, self.b, self.a
end

function ColorMixin:GetRGBAsBytes()
  return floor(self.r * 255 + 0.5), floor(self.g * 255 + 0.5), floor(self.b * 255 + 0.5)
end

function ColorMixin:SetRGBA(r, g, b, a)
  self.r, self.g, self.b, self.a = r, g, b, a
end

function ColorMixin:SetRGB(r, g, b)
  self:SetRGBA(r, g, b, nil)
end

function ColorMixin:IsEqualTo(other)
  return self.r == other.r and self.g == other.g and self.b == other.b and self.a == other.a
end

function ColorMixin:GenerateHexColor()
  return format("ff%02x%02x%02x", self:GetRGBAsBytes())
end

function ColorMixin:GenerateHexColorMarkup()
  return "|c" .. self:GenerateHexColor()
end

function ColorMixin:WrapTextInColorCode(text)
  return "|c" .. self:GenerateHexColor() .. text .. "|r"
end

function CreateColor(r, g, b, a)
  local color = {}
  for name, method in pairs(ColorMixin) do
    color[name] = method
  end
  color:SetRGBA(r, g, b, a)
  return color
end

function CreateColorFromBytes(r, g, b, a)
  return CreateColor(r / 255, g / 255, b / 255, a / 255)
end

function CreateColorFromHexString(hex)
  local a, r, g, b = strmatch(hex, "^(%x%x)(%x%x)(%x%x)(%x%x)$")
  return CreateColorFromBytes(tonumber(r, 16), tonumber(g, 16), tonumber(b, 16), tonumber(a, 16))
end

function WrapTextInColorCode(text, hex)
  return "|c" .. hex .. text .. "|r"
end

NORMAL_FONT_COLOR = CreateColor(1, 0.82, 0, 1)
HIGHLIGHT_FONT_COLOR = CreateColor(1, 1, 1, 1)
WHITE_FONT_COLOR = CreateColor(1, 1, 1, 1)
RED_FONT_COLOR = CreateColor(1, 0.125, 0.125, 1)
GREEN_FONT_COLOR = CreateColor(0.125, 1, 0.125, 1)
YELLOW_FONT_COLOR = CreateColor(1, 1, 0, 1)
ORANGE_FONT_COLOR = CreateColor(1, 0.5, 0.25, 1)
GRAY_FONT_COLOR = CreateColor(0.5, 0.5, 0.5, 1)
DISABLED_FONT_COLOR = CreateColor(0.5, 0.5, 0.5, 1)

NORMAL_FONT_COLOR_CODE = "|cffffd200"
HIGHLIGHT_FONT_COLOR_CODE = "|cffffffff"
RED_FONT_COLOR_CODE = "|cffff2020"
GREEN_FONT_COLOR_CODE = "|cff20ff20"
YELLOW_FONT_COLOR_CODE = "|cffffff00"
ORANGE_FONT_COLOR_CODE = "|cffff7f3f"
GRAY_FONT_COLOR_CODE = "|cff808080"
FONT_COLOR_CODE_CLOSE = "|r"

local CLASS_HEX = {
  WARRIOR = "ffc69b6d",
  PALADIN = "fff48cba",
  HUNTER = "ffaad372",
  ROGUE = "fffff468",
  PRIEST = "ffffffff",
  DEATHKNIGHT = "ffc41e3a",
  SHAMAN = "ff0070dd",
  MAGE = "ff3fc7eb",
  WARLOCK = "ff8788ee",
  MONK = "ff00ff98",
  DRUID = "ffff7c0a",
  DEMONHUNTER = "ffa330c9",
  EVOKER = "ff33937f",
}

RAID_CLASS_COLORS = {}

for class, hex in pairs(CLASS_HEX) do
  local color = CreateColorFromHexString(hex)
  color.colorStr = hex
  RAID_CLASS_COLORS[class] = color
end

function GetClassColor(class)
  local color = RAID_CLASS_COLORS[class]
  if color then
    return color.r, color.g, color.b, color.colorStr
  end
  return 1, 1, 1, "ffffffff"
end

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

ITEM_QUALITY_COLORS = {}

for quality, hex in pairs(QUALITY_HEX) do
  local color = CreateColorFromHexString(hex)
  ITEM_QUALITY_COLORS[quality] = { r = color.r, g = color.g, b = color.b, hex = "|c" .. hex, color = color }
end
