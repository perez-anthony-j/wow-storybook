--- Auras: no unit has any buff or debuff.

local LOOKUPS = {
  "GetPlayerAuraBySpellID",
  "GetUnitAuraBySpellID",
  "GetAuraDataByIndex",
  "GetAuraDataBySpellName",
  "GetAuraDataByAuraInstanceID",
  "GetBuffDataByIndex",
  "GetDebuffDataByIndex",
}

C_UnitAuras = {}

for _, name in ipairs(LOOKUPS) do
  C_UnitAuras[name] = function()
    return nil
  end
end

function C_UnitAuras.GetUnitAuras()
  return {}
end
