--- The client itself: a Windows client, not a GM client, whose window is
--- the size of `UIParent`, running at 60 frames a second with 20 ms latency.
--- Calls that would leave or reload the game do nothing. Every file asset
--- is reported as known, but a path resolves to no file ID.

function GetScreenWidth()
  return UIParent:GetWidth()
end

function GetScreenHeight()
  return UIParent:GetHeight()
end

function GetPhysicalScreenSize()
  return UIParent:GetSize()
end

function GetFramerate()
  return 60
end

function GetNetStats()
  return 0, 0, 20, 20
end

function GetFileIDFromPath()
  return nil
end

function GetAddOnMemoryUsage()
  return 0
end

GetAddOnCPUUsage = GetAddOnMemoryUsage

function IsWindowsClient()
  return true
end

function IsGMClient()
  return false
end

function IsMacClient()
  return false
end

IsLinuxClient = IsMacClient
IsTestBuild = IsMacClient
IsPublicTestClient = IsMacClient

local INERT = { "UpdateAddOnMemoryUsage", "UpdateAddOnCPUUsage", "Screenshot", "FlashClientIcon", "ReloadUI", "Logout", "Quit", "ForceQuit" }

for _, name in ipairs(INERT) do
  _G[name] = function() end
end

C_UI = {
  Reload = ReloadUI,
}

C_UIFileAsset = {}

function C_UIFileAsset.IsKnownFile()
  return true
end

C_EventUtils = {}

function C_EventUtils.IsEventValid()
  return true
end

C_GameRules = {}

function C_GameRules.IsGameRuleActive()
  return false
end

C_GameRules.IsHardcoreActive = C_GameRules.IsGameRuleActive
