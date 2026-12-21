--- Adds to the engine's `C_AddOns` the calls that need no knowledge of other
--- addons: the previewed addon is the only one installed and loads on
--- request; every other name is missing.

local function installed(name)
  return (C_AddOns.IsAddOnLoaded(name))
end

function C_AddOns.LoadAddOn(name)
  if installed(name) then
    return true, nil
  end
  return false, "MISSING"
end

function C_AddOns.IsAddOnLoadable(name)
  if installed(name) then
    return true, nil
  end
  return false, "MISSING"
end

function C_AddOns.GetAddOnDependencies()
  return nil
end

function C_AddOns.GetAddOnOptionalDependencies()
  return nil
end

function C_AddOns.EnableAddOn() end

function C_AddOns.DisableAddOn() end

function C_AddOns.SaveAddOns() end
