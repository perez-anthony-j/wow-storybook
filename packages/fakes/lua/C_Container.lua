--- Bags: a 16-slot backpack with every slot empty and no other bags, and
--- the client's inventory constants: four bag slots and one reagent bag slot.

Constants = { InventoryConstants = { NumBagSlots = 4, NumReagentBagSlots = 1 } }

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
