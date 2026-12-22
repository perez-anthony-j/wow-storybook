--- `EventRegistry`, the client's global callback registry, and `EventUtil`.
--- A callback is registered per event and owner and is called with the
--- owner, any bound arguments, then the arguments of `TriggerEvent`.
--- `EventUtil` runs a callback once an addon has loaded, once the player has
--- logged in, or the next time a game event fires.

local callbacks = {}
local lastOwnerID = 0

EventRegistry = {}

function EventRegistry:RegisterCallback(event, func, owner, ...)
  if owner == nil then
    lastOwnerID = lastOwnerID + 1
    owner = lastOwnerID
  end
  callbacks[event] = callbacks[event] or {}
  callbacks[event][owner] = GenerateClosure(func, owner, ...)
  return owner
end

function EventRegistry:RegisterCallbackWithHandle(event, func, owner, ...)
  owner = self:RegisterCallback(event, func, owner, ...)
  return {
    Unregister = function()
      self:UnregisterCallback(event, owner)
    end,
  }
end

function EventRegistry:UnregisterCallback(event, owner)
  if callbacks[event] then
    callbacks[event][owner] = nil
  end
end

function EventRegistry:TriggerEvent(event, ...)
  for _, callback in pairs(CopyTable(callbacks[event] or {}, true)) do
    securecallfunction(callback, ...)
  end
end

local eventFrame = CreateFrame("Frame")
eventFrame:Hide()
eventFrame:SetScript("OnEvent", function(_, event, ...)
  EventRegistry:TriggerEvent(event, ...)
end)

function EventRegistry:RegisterFrameEventAndCallback(frameEvent, func, owner, ...)
  eventFrame:RegisterEvent(frameEvent)
  return self:RegisterCallback(frameEvent, func, owner, ...)
end

EventUtil = {}

function EventUtil.RegisterOnceFrameEventAndCallback(frameEvent, callback, ...)
  local handle
  handle = EventRegistry:RegisterCallbackWithHandle(frameEvent, function(owner, ...)
    handle:Unregister()
    callback(...)
  end, nil, ...)
  eventFrame:RegisterEvent(frameEvent)
  return handle
end

function EventUtil.ContinueOnAddOnLoaded(addOnName, callback)
  if select(2, C_AddOns.IsAddOnLoaded(addOnName)) then
    callback()
    return
  end
  local handle
  handle = EventRegistry:RegisterCallbackWithHandle("ADDON_LOADED", function(owner, loadedName)
    if loadedName == addOnName then
      handle:Unregister()
      callback()
    end
  end)
  eventFrame:RegisterEvent("ADDON_LOADED")
end

function EventUtil.ContinueOnPlayerLogin(callback)
  EventUtil.RegisterOnceFrameEventAndCallback("PLAYER_LOGIN", callback)
end
