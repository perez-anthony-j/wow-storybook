--- Equipment: every slot of the character is empty. `GetInventorySlotInfo`
--- knows the standard slot names.

local SLOTS = {
  AMMOSLOT = 0,
  HEADSLOT = 1,
  NECKSLOT = 2,
  SHOULDERSLOT = 3,
  SHIRTSLOT = 4,
  CHESTSLOT = 5,
  WAISTSLOT = 6,
  LEGSSLOT = 7,
  FEETSLOT = 8,
  WRISTSLOT = 9,
  HANDSSLOT = 10,
  FINGER0SLOT = 11,
  FINGER1SLOT = 12,
  TRINKET0SLOT = 13,
  TRINKET1SLOT = 14,
  BACKSLOT = 15,
  MAINHANDSLOT = 16,
  SECONDARYHANDSLOT = 17,
  RANGEDSLOT = 18,
  TABARDSLOT = 19,
}

function GetInventorySlotInfo(slotName)
  return SLOTS[strupper(slotName)], "Interface\\PaperDoll\\UI-Backpack-EmptySlot"
end

local EMPTY_SLOT_QUERIES = { "GetInventoryItemID", "GetInventoryItemLink", "GetInventoryItemTexture", "GetInventoryItemQuality", "GetInventoryItemDurability" }

for _, name in ipairs(EMPTY_SLOT_QUERIES) do
  _G[name] = function()
    return nil
  end
end
