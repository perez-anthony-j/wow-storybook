--- Key bindings. Nothing is bound at the start. `SetBinding` and the
--- override setters are remembered, so `GetBindingKey` and `GetBindingAction`
--- report what was set, and `ClearOverrideBindings` drops one owner's
--- overrides.

local bindings = {}
local overrides = {}

function SetBinding(key, command)
  bindings[key] = command
  return true
end

function SetBindingClick(key, buttonName, button)
  bindings[key] = "CLICK " .. buttonName .. ":" .. (button or "LeftButton")
  return true
end

function GetBindingKey(command)
  local keys = {}
  for key, bound in pairs(bindings) do
    if bound == command then
      keys[#keys + 1] = key
    end
  end
  sort(keys)
  if #keys == 0 then
    return nil
  end
  return unpack(keys)
end

function GetBindingAction(key, checkOverride)
  local override = checkOverride and overrides[key]
  return override and override.action or bindings[key] or ""
end

function GetBindingByKey(key)
  return GetBindingAction(key, true)
end

function GetBindingText(key)
  return key or ""
end

function SetOverrideBinding(owner, isPriority, key, command)
  overrides[key] = command and { owner = owner, action = command }
end

function SetOverrideBindingClick(owner, isPriority, key, buttonName, button)
  overrides[key] = { owner = owner, action = "CLICK " .. buttonName .. ":" .. (button or "LeftButton") }
end

function SetOverrideBindingSpell(owner, isPriority, key, spell)
  overrides[key] = { owner = owner, action = "SPELL " .. spell }
end

function SetOverrideBindingItem(owner, isPriority, key, item)
  overrides[key] = { owner = owner, action = "ITEM " .. item }
end

function SetOverrideBindingMacro(owner, isPriority, key, macro)
  overrides[key] = { owner = owner, action = "MACRO " .. macro }
end

function ClearOverrideBindings(owner)
  for key, override in pairs(overrides) do
    if override.owner == owner then
      overrides[key] = nil
    end
  end
end

function GetCurrentBindingSet()
  return 1
end

function SaveBindings() end
