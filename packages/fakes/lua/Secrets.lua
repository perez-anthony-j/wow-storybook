--- Secret values. The preview never produces one: nothing is secret, every
--- value and table is accessible, and no addon restriction is active.

local SECRET_CHECKS = { "issecretvalue", "issecrettable", "hasanysecretvalues" }
local ACCESS_CHECKS = { "canaccessvalue", "canaccesstable", "canaccessallvalues", "canaccesssecrets" }

for _, name in ipairs(SECRET_CHECKS) do
  _G[name] = function()
    return false
  end
end

for _, name in ipairs(ACCESS_CHECKS) do
  _G[name] = function()
    return true
  end
end

function scrubsecretvalues(...)
  return ...
end

local PREDICATES = {
  "HasSecretRestrictions",
  "ShouldActionCooldownBeSecret",
  "ShouldAurasBeSecret",
  "ShouldCooldownsBeSecret",
  "ShouldSpellAuraBeSecret",
  "ShouldSpellBookItemCooldownBeSecret",
  "ShouldSpellCooldownBeSecret",
  "ShouldTotemSlotBeSecret",
  "ShouldTotemSpellBeSecret",
  "ShouldUnitAuraIndexBeSecret",
  "ShouldUnitAuraInstanceBeSecret",
  "ShouldUnitAuraSlotBeSecret",
  "ShouldUnitComparisonBeSecret",
  "ShouldUnitHealthMaxBeSecret",
  "ShouldUnitIdentityBeSecret",
  "ShouldUnitPowerBeSecret",
  "ShouldUnitPowerMaxBeSecret",
  "ShouldUnitSpellCastBeSecret",
  "ShouldUnitSpellCastingBeSecret",
  "ShouldUnitStatsBeSecret",
  "ShouldUnitThreatStateBeSecret",
  "ShouldUnitThreatValuesBeSecret",
}

local SECRECY_LEVELS = { "GetPowerTypeSecrecy", "GetSpellAuraSecrecy", "GetSpellCastSecrecy", "GetSpellCooldownSecrecy" }

C_Secrets = {}

for _, name in ipairs(PREDICATES) do
  C_Secrets[name] = function()
    return false
  end
end

for _, name in ipairs(SECRECY_LEVELS) do
  C_Secrets[name] = function()
    return 0
  end
end

function C_Secrets.CanCompareUnitTokens()
  return true
end

C_RestrictedActions = {}

function C_RestrictedActions.IsAddOnRestrictionActive()
  return false
end
