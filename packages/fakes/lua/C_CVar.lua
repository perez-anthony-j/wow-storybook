--- Console variables. The variables below exist with these defaults; any
--- other name reads as nil until it is set or registered. Names are
--- case-insensitive, values are stored as strings, and a set fires
--- `CVAR_UPDATE`. Also defines the bare `GetCVar`, `SetCVar`, `GetCVarBool`
--- and `GetCVarDefault`.

local FireEvent = Preview.FireEvent

local DEFAULTS = {
  ActionButtonUseKeyDown = "1",
  alwaysCompareItems = "0",
  autoDismount = "1",
  autoDismountFlying = "0",
  autoLootDefault = "0",
  autoSelfCast = "1",
  cameraDistanceMaxZoomFactor = "1.9",
  cameraFov = "90",
  chatStyle = "im",
  colorblindMode = "0",
  countdownForCooldowns = "1",
  GamePadEnable = "0",
  graphicsQuality = "5",
  lootUnderMouse = "0",
  mapFade = "1",
  minimapInsideZoom = "0",
  minimapZoom = "0",
  nameplateShowAll = "0",
  nameplateShowOnlyNames = "0",
  outlineModeShowLootEffectWhenDisabled = "0",
  portal = "US",
  questPOI = "1",
  raidGraphicsQuality = "5",
  rotateMinimap = "0",
  scriptErrors = "0",
  scriptProfile = "0",
  showTimestamps = "none",
  SoftTargetInteract = "0",
  Sound_DialogVolume = "1.0",
  Sound_EnableAllSound = "1",
  Sound_EnableAmbience = "1",
  Sound_EnableErrorSpeech = "1",
  Sound_EnableMusic = "1",
  Sound_EnableSFX = "1",
  Sound_MasterVolume = "1.0",
  Sound_MusicVolume = "0.4",
  Sound_SFXVolume = "1.0",
  taintLog = "0",
  textLocale = "enUS",
  timeMgrUseLocalTime = "0",
  timeMgrUseMilitaryTime = "0",
  uiScale = "1",
  UnitNameFriendlyPlayerName = "1",
  useUiScale = "0",
  whisperMode = "inline",
}

local defaults, values = {}, {}

for name, value in pairs(DEFAULTS) do
  defaults[strlower(name)] = value
  values[strlower(name)] = value
end

local function stored(value)
  if type(value) == "boolean" then
    return value and "1" or "0"
  end
  return tostring(value)
end

C_CVar = {}

function C_CVar.AreCVarsLoaded()
  return true
end

function C_CVar.RegisterCVar(name, value)
  local key = strlower(name)
  defaults[key] = stored(value or "")
  if values[key] == nil then
    values[key] = defaults[key]
  end
end

function C_CVar.GetCVar(name)
  return values[strlower(name)]
end

function C_CVar.GetCVarDefault(name)
  return defaults[strlower(name)]
end

function C_CVar.GetCVarBool(name)
  local value = values[strlower(name)]
  if value ~= nil then
    return value == "1"
  end
  return nil
end

function C_CVar.GetCVarInfo(name)
  local key = strlower(name)
  if values[key] ~= nil then
    return values[key], defaults[key] or "", false, false, false, false, false
  end
  return nil
end

function C_CVar.SetCVar(name, value)
  local key = strlower(name)
  if value == nil then
    value = defaults[key] or ""
  end
  values[key] = stored(value)
  FireEvent("CVAR_UPDATE", name, values[key])
  return true
end

function C_CVar.ResetCVar(name)
  return C_CVar.SetCVar(name, nil)
end

GetCVar = C_CVar.GetCVar
GetCVarBool = C_CVar.GetCVarBool
GetCVarDefault = C_CVar.GetCVarDefault
SetCVar = C_CVar.SetCVar
