--- Tooltips. `GameTooltip` and `ItemRefTooltip` are tooltip frames made with
--- `CreateFrame("GameTooltip", ...)`; the engine keeps their lines, owner and
--- size. This file adds what the engine leaves out: `TooltipDataProcessor`,
--- and on those two tooltips the data setters (`SetItemByID`, `SetSpellByID`,
--- `SetHyperlink`, `SetBagItem`, `SetInventoryItem`, `SetUnit`), which fill
--- the lines from `C_TooltipInfo`, run the post calls registered for the data
--- type and show the tooltip, with `GetTooltipData`, `GetPrimaryTooltipData`,
--- `GetUnit`, `GetItem` and `GetSpell`. The shared `GameTooltip_*` helpers are
--- defined here too.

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

local function fill(tooltip, data, unit)
  tooltip:ClearLines()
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

local function createTooltip(name)
  local tooltip = CreateFrame("GameTooltip", name, UIParent)
  states[tooltip] = {}
  for key, method in pairs(methods) do
    tooltip[key] = method
  end
  tooltip:HookScript("OnTooltipCleared", function(self)
    states[self].data, states[self].unit = nil, nil
  end)
  return tooltip
end

createTooltip("GameTooltip")
createTooltip("ItemRefTooltip")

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
