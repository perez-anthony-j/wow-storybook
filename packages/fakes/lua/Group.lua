--- Party, raid and guild state: the player is alone and has no guild.

LE_PARTY_CATEGORY_HOME = 1
LE_PARTY_CATEGORY_INSTANCE = 2

function IsInGroup()
  return false
end

IsInRaid = IsInGroup
IsInGuild = IsInGroup

function GetNumGroupMembers()
  return 0
end

GetNumSubgroupMembers = GetNumGroupMembers

function GetRaidRosterInfo()
  return nil
end

function GetRaidTargetIndex()
  return nil
end

function SetRaidTarget() end

function GetGuildInfo()
  return nil
end

function GetNumGuildMembers()
  return 0, 0, 0
end

function GetGuildRosterInfo()
  return nil
end

C_PartyInfo = {
  InviteUnit = function() end,
  UninviteUnit = function() end,
  LeaveParty = function() end,
  ConvertToRaid = function() end,
  IsPartyFull = function()
    return false
  end,
}

C_GuildInfo = {
  GuildRoster = function() end,
}
