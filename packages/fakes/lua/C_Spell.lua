--- Spell data. The spells below are known by ID, name or hyperlink; any
--- other positive ID is an instant spell named "Spell <ID>". Every spell is
--- cached, usable, off cooldown and has no charges.

local FireEvent = Preview.FireEvent

local SPELLS = {
  [116] = { name = "Frostbolt", iconID = 135846, castTime = 2000, minRange = 0, maxRange = 40 },
  [133] = { name = "Fireball", iconID = 135812, castTime = 2250, minRange = 0, maxRange = 40 },
  [1459] = { name = "Arcane Intellect", iconID = 135932, castTime = 0, minRange = 0, maxRange = 40 },
  [1953] = { name = "Blink", iconID = 135736, castTime = 0, minRange = 0, maxRange = 0 },
  [8690] = { name = "Hearthstone", iconID = 134414, castTime = 10000, minRange = 0, maxRange = 0 },
}

local function resolve(spellIdentifier)
  local id = tonumber(spellIdentifier) or tonumber(strmatch(spellIdentifier, "spell:(%d+)"))
  if not id then
    for knownID, spell in pairs(SPELLS) do
      if spell.name == spellIdentifier then
        return knownID, spell
      end
    end
    return
  end
  if id > 0 then
    return id, SPELLS[id] or { name = "Spell " .. id, iconID = 134400, castTime = 0, minRange = 0, maxRange = 0 }
  end
  return nil
end

C_Spell = {}

function C_Spell.GetSpellInfo(spellIdentifier)
  local id, spell = resolve(spellIdentifier)
  if spell then
    return { name = spell.name, iconID = spell.iconID, originalIconID = spell.iconID, castTime = spell.castTime, minRange = spell.minRange, maxRange = spell.maxRange, spellID = id }
  end
  return nil
end

function C_Spell.GetSpellName(spellIdentifier)
  local _, spell = resolve(spellIdentifier)
  return spell and spell.name
end

function C_Spell.GetSpellTexture(spellIdentifier)
  local _, spell = resolve(spellIdentifier)
  if spell then
    return spell.iconID, spell.iconID
  end
  return nil
end

function C_Spell.GetSpellLink(spellIdentifier)
  local id, spell = resolve(spellIdentifier)
  return spell and "|cff71d5ff|Hspell:" .. id .. ":0|h[" .. spell.name .. "]|h|r"
end

function C_Spell.GetSpellSubtext(spellIdentifier)
  return resolve(spellIdentifier) and ""
end

C_Spell.GetSpellDescription = C_Spell.GetSpellSubtext

function C_Spell.GetSpellCooldown(spellIdentifier)
  if resolve(spellIdentifier) then
    return { startTime = 0, duration = 0, isEnabled = true, isActive = false, modRate = 1 }
  end
  return nil
end

function C_Spell.GetSpellCharges()
  return nil
end

function C_Spell.GetSpellCastCount()
  return 0
end

function C_Spell.GetOverrideSpell(spellIdentifier)
  return (resolve(spellIdentifier))
end

function C_Spell.DoesSpellExist(spellIdentifier)
  return resolve(spellIdentifier) ~= nil
end

C_Spell.IsSpellDataCached = C_Spell.DoesSpellExist

function C_Spell.RequestLoadSpellData(spellIdentifier)
  local id = resolve(spellIdentifier)
  C_Timer.After(0, function()
    FireEvent("SPELL_DATA_LOAD_RESULT", id, id ~= nil)
  end)
end

function C_Spell.IsSpellUsable(spellIdentifier)
  return resolve(spellIdentifier) ~= nil, false
end

function C_Spell.IsSpellPassive()
  return false
end

function C_Spell.IsSpellInRange()
  return nil
end
