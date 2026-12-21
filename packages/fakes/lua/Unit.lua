--- Unit queries. The only unit that exists is "player": a level 80 human
--- mage named Player on the realm Forever, alive, out of combat and not in a
--- group. Every other unit token is an absent unit.

local NAME, REALM, GUID, LEVEL = "Player", "Forever", "Player-1-00000001", 80

local function exists(unit)
  return unit == "player"
end

local PLAYER_FLAGS = {
  UnitExists = true,
  UnitIsPlayer = true,
  UnitPlayerControlled = true,
  UnitIsConnected = true,
  UnitIsVisible = true,
  UnitAffectingCombat = false,
  UnitIsDead = false,
  UnitIsGhost = false,
  UnitIsDeadOrGhost = false,
  UnitIsFeignDeath = false,
  UnitIsAFK = false,
  UnitIsDND = false,
  UnitIsPVP = false,
  UnitIsTapDenied = false,
  UnitOnTaxi = false,
  UnitInVehicle = false,
  UnitHasVehicleUI = false,
  UnitInParty = false,
  UnitIsGroupLeader = false,
  UnitIsGroupAssistant = false,
}

for name, value in pairs(PLAYER_FLAGS) do
  _G[name] = function(unit)
    return exists(unit) and value
  end
end

function UnitName(unit)
  if exists(unit) then
    return NAME, nil
  end
  return nil
end

UnitNameUnmodified = UnitName

function UnitFullName(unit)
  if exists(unit) then
    return NAME, REALM
  end
  return nil
end

function UnitPVPName(unit)
  if exists(unit) then
    return NAME
  end
  return nil
end

function GetUnitName(unit)
  return (UnitName(unit))
end

function UnitGUID(unit)
  if exists(unit) then
    return GUID
  end
  return nil
end

function UnitTokenFromGUID(guid)
  if guid == GUID then
    return "player"
  end
  return nil
end

function UnitLevel(unit)
  return exists(unit) and LEVEL or 0
end

UnitEffectiveLevel = UnitLevel

function UnitClass(unit)
  if exists(unit) then
    return "Mage", "MAGE", 8
  end
  return nil
end

function UnitClassBase(unit)
  if exists(unit) then
    return "MAGE", 8
  end
  return nil
end

function UnitRace(unit)
  if exists(unit) then
    return "Human", "Human", 1
  end
  return nil
end

function UnitSex(unit)
  if exists(unit) then
    return 2
  end
  return nil
end

function UnitFactionGroup(unit)
  if exists(unit) then
    return "Alliance", "Alliance"
  end
  return nil
end

function UnitClassification(unit)
  if exists(unit) then
    return "normal"
  end
  return nil
end

function UnitCreatureType(unit)
  if exists(unit) then
    return "Humanoid", 7
  end
  return nil
end

function UnitCreatureFamily()
  return nil
end

function UnitIsUnit(unit, other)
  return exists(unit) and unit == other
end

function UnitIsFriend(unit, other)
  return exists(unit) and exists(other)
end

UnitCanAssist = UnitIsFriend

function UnitIsEnemy()
  return false
end

UnitCanAttack = UnitIsEnemy

function UnitReaction(unit, other)
  if exists(unit) and exists(other) then
    return 5
  end
  return nil
end

function UnitInRaid()
  return nil
end

function UnitGroupRolesAssigned()
  return "NONE"
end

function UnitThreatSituation()
  return nil
end

function UnitCastingInfo()
  return nil
end

function UnitChannelInfo()
  return nil
end

function UnitHealth(unit)
  return exists(unit) and 10000 or 0
end

UnitHealthMax = UnitHealth

function UnitPower(unit)
  return exists(unit) and 5000 or 0
end

UnitPowerMax = UnitPower

function UnitPowerType(unit)
  if exists(unit) then
    return 0, "MANA"
  end
  return nil
end

function UnitXP(unit)
  return exists(unit) and 12000 or 0
end

function UnitXPMax(unit)
  return exists(unit) and 100000 or 0
end

function UnitPosition(unit)
  if exists(unit) then
    return -8833.4, 628.3, 0, 0
  end
  return nil
end
