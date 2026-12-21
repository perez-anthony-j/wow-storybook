--- Item data. The items below are known by ID, name, `item:ID` string or
--- hyperlink; any other positive ID is a common junk item named "Item <ID>".
--- Everything is cached, nothing is owned or equipped, and
--- `RequestLoadItemDataByID` answers with `ITEM_DATA_LOAD_RESULT` on the
--- next frame.

local FireEvent = Preview.FireEvent

local ITEMS = {
  [159] = { name = "Refreshing Spring Water", quality = 1, level = 1, minLevel = 0, type = "Consumable", subType = "Food & Drink", stack = 200, equipLoc = "", icon = 132794, price = 1, classID = 0, subclassID = 5, bind = 0, inventoryType = 0 },
  [2589] = { name = "Linen Cloth", quality = 1, level = 5, minLevel = 0, type = "Tradeskill", subType = "Cloth", stack = 200, equipLoc = "", icon = 132889, price = 13, classID = 7, subclassID = 5, bind = 0, inventoryType = 0 },
  [6948] = { name = "Hearthstone", quality = 1, level = 1, minLevel = 0, type = "Miscellaneous", subType = "Junk", stack = 1, equipLoc = "", icon = 134414, price = 0, classID = 15, subclassID = 0, bind = 1, inventoryType = 0 },
  [11122] = { name = "Carrot on a Stick", quality = 2, level = 40, minLevel = 0, type = "Armor", subType = "Miscellaneous", stack = 1, equipLoc = "INVTYPE_TRINKET", icon = 134010, price = 0, classID = 4, subclassID = 0, bind = 1, inventoryType = 12 },
  [19019] = { name = "Thunderfury, Blessed Blade of the Windseeker", quality = 5, level = 80, minLevel = 60, type = "Weapon", subType = "One-Handed Swords", stack = 1, equipLoc = "INVTYPE_WEAPON", icon = 135349, price = 255355, classID = 2, subclassID = 7, bind = 1, inventoryType = 13 },
}

local CLASS_NAMES = {
  [0] = "Consumable",
  [1] = "Container",
  [2] = "Weapon",
  [3] = "Gem",
  [4] = "Armor",
  [5] = "Reagent",
  [7] = "Tradeskill",
  [9] = "Recipe",
  [12] = "Quest",
  [15] = "Miscellaneous",
}

local function resolve(itemInfo)
  local id = tonumber(itemInfo) or tonumber(strmatch(itemInfo, "item:(%d+)"))
  if not id then
    for knownID, item in pairs(ITEMS) do
      if item.name == itemInfo then
        return knownID, item
      end
    end
    return
  end
  if id > 0 then
    return id, ITEMS[id] or { name = "Item " .. id, quality = 1, level = 1, minLevel = 0, type = "Miscellaneous", subType = "Junk", stack = 1, equipLoc = "", icon = 134400, price = 0, classID = 15, subclassID = 0, bind = 0, inventoryType = 0 }
  end
  return nil
end

local function link(id, item)
  return ITEM_QUALITY_COLORS[item.quality].hex .. "|Hitem:" .. id .. "::::::::80:::::::::|h[" .. item.name .. "]|h|r"
end

C_Item = {}

function C_Item.GetItemInfo(itemInfo)
  local id, item = resolve(itemInfo)
  if item then
    return item.name, link(id, item), item.quality, item.level, item.minLevel, item.type, item.subType, item.stack, item.equipLoc, item.icon, item.price, item.classID, item.subclassID, item.bind, 0, nil, false, ""
  end
  return nil
end

function C_Item.GetItemInfoInstant(itemInfo)
  local id, item = resolve(itemInfo)
  if item then
    return id, item.type, item.subType, item.equipLoc, item.icon, item.classID, item.subclassID
  end
  return nil
end

function C_Item.GetItemIDForItemInfo(itemInfo)
  return (resolve(itemInfo))
end

function C_Item.GetItemLink(itemInfo)
  local id, item = resolve(itemInfo)
  return item and link(id, item)
end

local FIELD_GETTERS = {
  GetItemNameByID = "name",
  GetItemIconByID = "icon",
  GetItemQualityByID = "quality",
  GetItemInventoryTypeByID = "inventoryType",
  GetItemMaxStackSizeByID = "stack",
}

for name, field in pairs(FIELD_GETTERS) do
  C_Item[name] = function(itemInfo)
    local _, item = resolve(itemInfo)
    return item and item[field]
  end
end

function C_Item.GetDetailedItemLevelInfo(itemInfo)
  local _, item = resolve(itemInfo)
  if item then
    return item.level, false, item.level
  end
  return nil
end

function C_Item.DoesItemExistByID(itemInfo)
  return resolve(itemInfo) ~= nil
end

C_Item.IsItemDataCachedByID = C_Item.DoesItemExistByID

function C_Item.RequestLoadItemDataByID(itemInfo)
  local id = resolve(itemInfo)
  C_Timer.After(0, function()
    FireEvent("ITEM_DATA_LOAD_RESULT", id, id ~= nil)
  end)
end

function C_Item.IsEquippableItem(itemInfo)
  local _, item = resolve(itemInfo)
  return item ~= nil and item.equipLoc ~= ""
end

function C_Item.IsEquippedItem()
  return false
end

function C_Item.IsUsableItem(itemInfo)
  return resolve(itemInfo) ~= nil, false
end

function C_Item.GetItemCount()
  return 0
end

function C_Item.GetItemCooldown()
  return 0, 0, true
end

function C_Item.GetItemSpell()
  return nil
end

function C_Item.GetItemStats()
  return {}
end

function C_Item.GetItemQualityColor(quality)
  local color = ITEM_QUALITY_COLORS[quality]
  return color.r, color.g, color.b, strsub(color.hex, 3)
end

function C_Item.GetItemClassInfo(classID)
  return CLASS_NAMES[classID]
end

function C_Item.GetItemSubClassInfo(classID, subclassID)
  for _, item in pairs(ITEMS) do
    if item.classID == classID and item.subclassID == subclassID then
      return item.subType, false
    end
  end
  return nil
end
