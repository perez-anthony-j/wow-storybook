--- The client's common font objects, created with `CreateFont`: the
--- `SystemFont_*`, `GameFont*`, `GameTooltip*` and number fonts addons name in
--- `SetFontObject`, `inherits=` and `SetNormalFontObject`. A font object that
--- the client derives from another follows it with `SetFontObject`.

local FRIZQT, ARIALN = "Fonts\\FRIZQT__.TTF", "Fonts\\ARIALN.TTF"

local function font(name, file, height, flags, r, g, b, shadow)
  local object = CreateFont(name)
  object:SetFont(file, height, flags)
  object:SetTextColor(r, g, b)
  if shadow then
    object:SetShadowColor(0, 0, 0)
    object:SetShadowOffset(1, -1)
  end
  return object
end

local function derived(name, parent, r, g, b)
  local object = CreateFont(name)
  object:SetFontObject(parent)
  object:SetTextColor(r, g, b)
  return object
end

font("SystemFont_Small", FRIZQT, 10, "", 1, 1, 1)
font("SystemFont_Med1", FRIZQT, 12, "", 1, 1, 1)
font("SystemFont_Large", FRIZQT, 16, "", 1, 1, 1)

local normal = font("GameFontNormal", FRIZQT, 12, "", 1, 0.82, 0, true)
local normalSmall = font("GameFontNormalSmall", FRIZQT, 10, "", 1, 0.82, 0, true)
local normalLarge = font("GameFontNormalLarge", FRIZQT, 16, "", 1, 0.82, 0, true)
font("GameFontNormalHuge", FRIZQT, 20, "", 1, 0.82, 0, true)

derived("GameFontHighlight", normal, 1, 1, 1)
derived("GameFontHighlightSmall", normalSmall, 1, 1, 1)
derived("GameFontHighlightLarge", normalLarge, 1, 1, 1)
derived("GameFontDisable", normal, 0.5, 0.5, 0.5)
derived("GameFontDisableSmall", normalSmall, 0.5, 0.5, 0.5)
derived("GameFontRed", normal, 1, 0.1, 0.1)
derived("GameFontGreen", normal, 0.1, 1, 0.1)
font("GameFontWhite", FRIZQT, 12, "", 1, 1, 1)

font("GameTooltipText", FRIZQT, 12, "", 1, 1, 1):SetJustifyH("LEFT")
font("GameTooltipHeaderText", FRIZQT, 14, "", 1, 1, 1):SetJustifyH("LEFT")

font("ChatFontNormal", ARIALN, 14, "", 1, 1, 1, true)
font("NumberFontNormal", ARIALN, 14, "OUTLINE", 1, 1, 1)
