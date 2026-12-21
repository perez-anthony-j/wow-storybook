--- The logged-in character and its realm, beyond what the Unit functions
--- report: standing still, unmounted and rested in a city on the US region,
--- carrying 123 gold 45 silver 67 copper, with no professions.

function GetRealmName()
  return "Forever"
end

GetNormalizedRealmName = GetRealmName

function GetRealmID()
  return 1
end

function GetCurrentRegion()
  return 1
end

function GetCurrentRegionName()
  return "US"
end

function RegionalUniqueNamesEnabled()
  return false
end

function IsLoggedIn()
  return true
end

function GetServerTime()
  return time()
end

function GetGameTime()
  return 12, 0
end

function GetMoney()
  return 1234567
end

function GetMaxPlayerLevel()
  return 80
end

function GetXPExhaustion()
  return nil
end

function GetPlayerInfoByGUID(guid)
  if guid == UnitGUID("player") then
    local className, classFilename = UnitClass("player")
    local raceName, raceFilename = UnitRace("player")
    return className, classFilename, raceName, raceFilename, UnitSex("player"), (UnitName("player")), ""
  end
  return nil
end

function Ambiguate(fullName)
  return (gsub(fullName, "%-" .. GetNormalizedRealmName() .. "$", ""))
end

function GetPlayerFacing()
  return 0
end

function GetUnitSpeed()
  return 0, 7, 7, 4.7222
end

local STATE_FLAGS = {
  IsMounted = false,
  IsFlying = false,
  IsSwimming = false,
  IsFalling = false,
  IsStealthed = false,
  IsPlayerMoving = false,
  IsIndoors = false,
  IsResting = true,
  IsEncounterInProgress = false,
}

for name, value in pairs(STATE_FLAGS) do
  _G[name] = function()
    return value
  end
end

function Dismount() end

function GetBindLocation()
  return "Stormwind City"
end

function GetProfessions()
  return nil
end
