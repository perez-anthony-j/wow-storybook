--- Where the player is: the open world, in the Trade District of Stormwind
--- City, outside any instance.

function IsInInstance()
  return false, "none"
end

function GetInstanceInfo()
  return "Eastern Kingdoms", "none", 0, "", 5, 0, false, 0, 0, nil, false
end

function GetDifficultyInfo(difficultyID)
  if difficultyID == 1 then
    return "Normal", "party", false, false, false, false, nil, false, 1, 5, true
  end
  return nil
end

function GetRealZoneText()
  return "Stormwind City"
end

GetZoneText = GetRealZoneText

function GetSubZoneText()
  return "Trade District"
end

GetMinimapZoneText = GetSubZoneText
