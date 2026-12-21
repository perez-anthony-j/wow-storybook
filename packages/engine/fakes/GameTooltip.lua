--- Tooltips. `GameTooltip` and `ItemRefTooltip` are plain frames carrying the
--- tooltip methods in Lua. Lines are font strings laid out by `Show` on a dark
--- background; `SetOwner` anchors to the owner and `Hide` clears the lines
--- and the owner. The data setters fill the tooltip from `C_TooltipInfo` and
--- run the `TooltipDataProcessor` calls registered for the data type. The
--- scripts `OnTooltipCleared`, `OnTooltipSetDefaultAnchor` and
--- `OnTooltipAddMoney` are accepted; only `OnTooltipCleared` ever runs.

local frameMethods = getmetatable(UIParent).__index

local FONT, HEADER_SIZE, TEXT_SIZE, PADDING, LINE_GAP, COLUMN_GAP = "Fonts\\FRIZQT__.TTF", 14, 12, 10, 2, 40

local TOOLTIP_SCRIPTS = { OnTooltipCleared = true, OnTooltipSetDefaultAnchor = true, OnTooltipAddMoney = true }

local OWNER_ANCHORS = {
  ANCHOR_TOP = { "BOTTOM", "TOP" },
  ANCHOR_RIGHT = { "BOTTOMLEFT", "TOPRIGHT" },
  ANCHOR_BOTTOM = { "TOP", "BOTTOM" },
  ANCHOR_LEFT = { "BOTTOMRIGHT", "TOPLEFT" },
  ANCHOR_TOPRIGHT = { "BOTTOMRIGHT", "TOPRIGHT" },
  ANCHOR_BOTTOMRIGHT = { "TOPLEFT", "BOTTOMRIGHT" },
  ANCHOR_TOPLEFT = { "BOTTOMLEFT", "TOPLEFT" },
  ANCHOR_BOTTOMLEFT = { "TOPRIGHT", "BOTTOMLEFT" },
}

local DATA_SETTERS = {
  SetItemByID = "GetItemByID",
  SetSpellByID = "GetSpellByID",
  SetHyperlink = "GetHyperlink",
  SetBagItem = "GetBagItem",
  SetInventoryItem = "GetInventoryItem",
}

local states = {}
local postCalls = {}

TooltipDataProcessor = { AllTypes = "ALL" }

function TooltipDataProcessor.AddTooltipPostCall(dataType, func)
  postCalls[dataType] = postCalls[dataType] or {}
  tinsert(postCalls[dataType], func)
end

function TooltipDataProcessor.AddTooltipPreCall() end

function TooltipDataProcessor.AddLinePreCall() end

function TooltipDataProcessor.AddLinePostCall() end

local function clear(tooltip)
  local state = states[tooltip]
  for index = 1, state.count do
    state.left[index]:Hide()
    state.right[index]:Hide()
  end
  state.count, state.data, state.unit = 0, nil, nil
  for _, handler in ipairs(state.scripts.OnTooltipCleared or {}) do
    securecallfunction(handler, tooltip)
  end
end

local function fill(tooltip, data, unit)
  clear(tooltip)
  if not data then
    return
  end
  states[tooltip].data, states[tooltip].unit = data, unit
  for _, line in ipairs(data.lines) do
    tooltip:AddLine(line.leftText, line.leftColor:GetRGB())
  end
  for _, dataType in ipairs({ data.type, TooltipDataProcessor.AllTypes }) do
    for _, func in ipairs(postCalls[dataType] or {}) do
      securecallfunction(func, tooltip, data)
    end
  end
  tooltip:Show()
end

local methods = {}

function methods:IsForbidden()
  return false
end

function methods:SetScript(script, handler)
  if TOOLTIP_SCRIPTS[script] then
    states[self].scripts[script] = handler and { handler }
  else
    frameMethods.SetScript(self, script, handler)
  end
end

function methods:HookScript(script, hook)
  if TOOLTIP_SCRIPTS[script] then
    local scripts = states[self].scripts
    scripts[script] = scripts[script] or {}
    tinsert(scripts[script], hook)
  else
    frameMethods.HookScript(self, script, hook)
  end
end

function methods:GetScript(script)
  if TOOLTIP_SCRIPTS[script] then
    local handlers = states[self].scripts[script]
    return handlers and handlers[1]
  end
  return frameMethods.GetScript(self, script)
end

function methods:HasScript(script)
  return TOOLTIP_SCRIPTS[script] or frameMethods.HasScript(self, script)
end

function methods:SetOwner(owner, anchor, offsetX, offsetY)
  self:Hide()
  states[self].owner = owner
  self:SetAnchorType(anchor or "ANCHOR_TOPRIGHT", offsetX, offsetY)
end

function methods:SetAnchorType(anchor, offsetX, offsetY)
  local state = states[self]
  local points = OWNER_ANCHORS[anchor]
  state.anchor = anchor
  if points then
    self:ClearAllPoints()
    self:SetPoint(points[1], state.owner, points[2], offsetX or 0, offsetY or 0)
  elseif anchor == "ANCHOR_CURSOR" then
    self:ClearAllPoints()
    self:SetPoint("BOTTOMLEFT", UIParent, "BOTTOMLEFT", GetCursorPosition())
  elseif anchor == "ANCHOR_NONE" then
    self:ClearAllPoints()
  end
end

function methods:GetAnchorType()
  return states[self].anchor
end

function methods:GetOwner()
  return states[self].owner
end

function methods:IsOwned(frame)
  return states[self].owner == frame
end

function methods:Hide()
  frameMethods.Hide(self)
  states[self].owner = nil
  clear(self)
end

methods.FadeOut = methods.Hide

function methods:ClearLines()
  clear(self)
end

function methods:NumLines()
  return states[self].count
end

function methods:GetLeftLine(index)
  return states[self].left[index]
end

function methods:GetRightLine(index)
  return states[self].right[index]
end

function methods:AddDoubleLine(leftText, rightText, leftR, leftG, leftB, rightR, rightG, rightB)
  local state = states[self]
  local index = state.count + 1
  local name = self:GetName()
  if not state.left[index] then
    state.left[index] = self:CreateFontString(name and name .. "TextLeft" .. index, "ARTWORK")
    state.right[index] = self:CreateFontString(name and name .. "TextRight" .. index, "ARTWORK")
    state.left[index]:SetFont(FONT, index == 1 and HEADER_SIZE or TEXT_SIZE, "")
    state.right[index]:SetFont(FONT, index == 1 and HEADER_SIZE or TEXT_SIZE, "")
    state.left[index]:SetJustifyH("LEFT")
    state.right[index]:SetJustifyH("RIGHT")
  end
  local left, right = state.left[index], state.right[index]
  left:SetText(leftText)
  left:SetTextColor(leftR or NORMAL_FONT_COLOR.r, leftG or NORMAL_FONT_COLOR.g, leftB or NORMAL_FONT_COLOR.b)
  left:Show()
  right:SetText(rightText or "")
  right:SetTextColor(rightR or NORMAL_FONT_COLOR.r, rightG or NORMAL_FONT_COLOR.g, rightB or NORMAL_FONT_COLOR.b)
  right:SetShown(rightText ~= nil)
  state.count = index
end

function methods:AddLine(text, r, g, b)
  self:AddDoubleLine(text, nil, r, g, b)
end

function methods:SetText(text, r, g, b)
  clear(self)
  self:AddLine(text, r, g, b)
  self:Show()
end

function methods:SetMinimumWidth(width)
  states[self].minimumWidth = width
end

function methods:GetMinimumWidth()
  return states[self].minimumWidth, false
end

function methods:SetPadding(right, bottom, left, top)
  states[self].padding = { right, bottom, left or 0, top or 0 }
end

function methods:GetPadding()
  return unpack(states[self].padding)
end

function methods:Show()
  local state = states[self]
  local width, offset = state.minimumWidth - 2 * PADDING, PADDING
  for index = 1, state.count do
    local left, right = state.left[index], state.right[index]
    left:ClearAllPoints()
    left:SetPoint("TOPLEFT", self, "TOPLEFT", PADDING, -offset)
    right:ClearAllPoints()
    right:SetPoint("TOPRIGHT", self, "TOPRIGHT", -PADDING, -offset)
    width = max(width, left:GetStringWidth() + (right:IsShown() and right:GetStringWidth() + COLUMN_GAP or 0))
    offset = offset + left:GetStringHeight() + LINE_GAP
  end
  self:SetSize(width + 2 * PADDING + state.padding[1] + state.padding[3], offset - LINE_GAP + PADDING + state.padding[2] + state.padding[4])
  frameMethods.Show(self)
end

for method, getter in pairs(DATA_SETTERS) do
  methods[method] = function(self, ...)
    fill(self, C_TooltipInfo[getter](...))
  end
end

function methods:SetUnit(unit)
  fill(self, C_TooltipInfo.GetUnit(unit), unit)
end

function methods:GetTooltipData()
  return states[self].data
end

methods.GetPrimaryTooltipData = methods.GetTooltipData

function methods:GetUnit()
  local state = states[self]
  if state.unit then
    return UnitName(state.unit), state.unit, state.data.guid
  end
  return nil
end

function methods:GetItem()
  local data = states[self].data
  if data and data.type == Enum.TooltipDataType.Item then
    local name, link = C_Item.GetItemInfo(data.id)
    return name, link, data.id
  end
  return nil
end

function methods:GetSpell()
  local data = states[self].data
  if data and data.type == Enum.TooltipDataType.Spell then
    return C_Spell.GetSpellName(data.id), data.id
  end
  return nil
end

local function createTooltip(name, parent)
  local tooltip = CreateFrame("Frame", name, parent)
  states[tooltip] = { count = 0, left = {}, right = {}, scripts = {}, minimumWidth = 0, padding = { 0, 0, 0, 0 } }
  for key, method in pairs(methods) do
    tooltip[key] = method
  end
  local background = tooltip:CreateTexture(nil, "BACKGROUND")
  background:SetAllPoints()
  background:SetColorTexture(0.05, 0.05, 0.08, 0.92)
  tooltip:SetFrameStrata("TOOLTIP")
  frameMethods.Hide(tooltip)
  return tooltip
end

createTooltip("GameTooltip", UIParent)
createTooltip("ItemRefTooltip", UIParent)

function GameTooltip_SetDefaultAnchor(tooltip, parent)
  tooltip:SetOwner(parent, "ANCHOR_NONE")
  tooltip:SetPoint("BOTTOMRIGHT", UIParent, "BOTTOMRIGHT", -13, 64)
end

function GameTooltip_Hide()
  GameTooltip:Hide()
end

function GameTooltip_SetTitle(tooltip, text, color)
  tooltip:SetText(text, (color or HIGHLIGHT_FONT_COLOR):GetRGB())
end

function GameTooltip_AddColoredLine(tooltip, text, color)
  tooltip:AddLine(text, color:GetRGB())
end

function GameTooltip_AddNormalLine(tooltip, text)
  GameTooltip_AddColoredLine(tooltip, text, NORMAL_FONT_COLOR)
end

function GameTooltip_AddHighlightLine(tooltip, text)
  GameTooltip_AddColoredLine(tooltip, text, HIGHLIGHT_FONT_COLOR)
end

function GameTooltip_AddErrorLine(tooltip, text)
  GameTooltip_AddColoredLine(tooltip, text, RED_FONT_COLOR)
end

function GameTooltip_AddInstructionLine(tooltip, text)
  GameTooltip_AddColoredLine(tooltip, text, GREEN_FONT_COLOR)
end
