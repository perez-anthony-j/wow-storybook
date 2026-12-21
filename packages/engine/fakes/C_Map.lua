--- The world map. The player stands in the middle of Stormwind City (map
--- 84), under Elwynn Forest, Eastern Kingdoms, Azeroth and the cosmic map.
--- Other map IDs are unknown. One user waypoint can be set, read and cleared.

local MAPS = {
  [946] = { mapID = 946, name = "Cosmic", mapType = 0, parentMapID = 0, flags = 0 },
  [947] = { mapID = 947, name = "Azeroth", mapType = 1, parentMapID = 946, flags = 0 },
  [13] = { mapID = 13, name = "Eastern Kingdoms", mapType = 2, parentMapID = 947, flags = 0 },
  [37] = { mapID = 37, name = "Elwynn Forest", mapType = 3, parentMapID = 13, flags = 0 },
  [84] = { mapID = 84, name = "Stormwind City", mapType = 3, parentMapID = 37, flags = 0 },
}

local waypoint

C_Map = {}

function C_Map.GetBestMapForUnit(unit)
  if UnitExists(unit) then
    return 84
  end
  return nil
end

function C_Map.GetMapInfo(uiMapID)
  local map = MAPS[uiMapID]
  return map and CopyTable(map)
end

function C_Map.GetMapChildrenInfo(uiMapID, mapType)
  local children = {}
  for _, map in pairs(MAPS) do
    if map.parentMapID == uiMapID and (mapType == nil or map.mapType == mapType) then
      children[#children + 1] = CopyTable(map)
    end
  end
  return children
end

function C_Map.GetPlayerMapPosition(uiMapID, unit)
  if uiMapID == 84 and UnitExists(unit) then
    return CreateVector2D(0.5, 0.5)
  end
  return nil
end

function C_Map.GetWorldPosFromMapPos(uiMapID, mapPosition)
  return 0, CreateVector2D(mapPosition:GetXY())
end

function C_Map.GetMapRectOnMap()
  return 0, 1, 0, 1
end

function C_Map.GetMapGroupID()
  return nil
end

function C_Map.GetAreaInfo(areaID)
  if areaID == 1519 then
    return "Stormwind City"
  end
  return nil
end

function C_Map.CanSetUserWaypointOnMap(uiMapID)
  return MAPS[uiMapID] ~= nil
end

function C_Map.SetUserWaypoint(point)
  waypoint = point
end

function C_Map.GetUserWaypoint()
  return waypoint
end

function C_Map.HasUserWaypoint()
  return waypoint ~= nil
end

function C_Map.ClearUserWaypoint()
  waypoint = nil
end
