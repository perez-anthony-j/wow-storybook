--- Bags: a 16-slot backpack with every slot empty and no other bags.

BACKPACK_CONTAINER = 0
NUM_BAG_SLOTS = 4
NUM_TOTAL_EQUIPPED_BAG_SLOTS = 5

C_Container = {}

function C_Container.GetContainerNumSlots(containerIndex)
  return containerIndex == BACKPACK_CONTAINER and 16 or 0
end

function C_Container.GetContainerNumFreeSlots(containerIndex)
  return C_Container.GetContainerNumSlots(containerIndex), 0
end

function C_Container.GetContainerItemInfo()
  return nil
end

function C_Container.GetContainerItemID()
  return nil
end

function C_Container.GetContainerItemLink()
  return nil
end

function C_Container.GetContainerItemQuestInfo()
  return { isQuestItem = false, isActive = false }
end

function C_Container.GetItemCooldown()
  return 0, 0, 1
end

function C_Container.ContainerIDToInventoryID(containerIndex)
  return containerIndex + 30
end

function C_Container.PickupContainerItem() end

function C_Container.UseContainerItem() end
