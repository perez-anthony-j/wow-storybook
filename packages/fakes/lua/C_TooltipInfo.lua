--- Tooltip data for items, spells and units, built from the item, spell and
--- unit fakes: a name line and one line of detail. Bag and inventory slots
--- are empty, so they give no data.

local lastInstanceID = 0

local function tooltipData(dataType, id, name, nameType, nameColor, detail)
  lastInstanceID = lastInstanceID + 1
  return {
    type = dataType,
    id = id,
    dataInstanceID = lastInstanceID,
    lines = {
      { type = nameType, leftText = name, leftColor = nameColor },
      { type = Enum.TooltipDataLineType.None, leftText = detail, leftColor = HIGHLIGHT_FONT_COLOR },
    },
  }
end

C_TooltipInfo = {}

function C_TooltipInfo.GetItemByID(itemID)
  local name, _, quality, _, _, _, subType = C_Item.GetItemInfo(itemID)
  if name then
    return tooltipData(Enum.TooltipDataType.Item, itemID, name, Enum.TooltipDataLineType.ItemName, ITEM_QUALITY_COLORS[quality].color, subType)
  end
  return nil
end

function C_TooltipInfo.GetSpellByID(spellID)
  local name = C_Spell.GetSpellName(spellID)
  if name then
    return tooltipData(Enum.TooltipDataType.Spell, spellID, name, Enum.TooltipDataLineType.SpellName, HIGHLIGHT_FONT_COLOR, "Instant")
  end
  return nil
end

function C_TooltipInfo.GetHyperlink(hyperlink)
  local kind, id = strmatch(hyperlink, "(%l+):(%d+)")
  if kind == "item" then
    return C_TooltipInfo.GetItemByID(tonumber(id))
  elseif kind == "spell" then
    return C_TooltipInfo.GetSpellByID(tonumber(id))
  end
  return nil
end

function C_TooltipInfo.GetUnit(unit)
  if UnitExists(unit) then
    local className, classFilename = UnitClass(unit)
    local data = tooltipData(Enum.TooltipDataType.Unit, nil, UnitName(unit), Enum.TooltipDataLineType.UnitName, RAID_CLASS_COLORS[classFilename], format("Level %d %s %s", UnitLevel(unit), UnitRace(unit), className))
    data.guid = UnitGUID(unit)
    return data
  end
  return nil
end

function C_TooltipInfo.GetBagItem()
  return nil
end

function C_TooltipInfo.GetInventoryItem()
  return nil
end
