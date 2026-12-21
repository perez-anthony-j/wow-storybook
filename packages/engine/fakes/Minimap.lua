--- The minimap: a 140 by 140 frame named `Minimap` in the top right corner
--- with nothing drawn in it, at zoom level 0 of 6, and the
--- `AddonCompartmentFrame` that collects addon entries: 24 by 24 at the top
--- left of the minimap and hidden until an addon is registered.

local zoom = 0

CreateFrame("Frame", "Minimap", UIParent)
Minimap:SetSize(140, 140)
Minimap:SetPoint("TOPRIGHT", UIParent, "TOPRIGHT", -24, -36)

function Minimap:GetZoom()
  return zoom
end

function Minimap:SetZoom(level)
  zoom = level
end

function Minimap:GetZoomLevels()
  return 6
end

CreateFrame("Frame", "AddonCompartmentFrame", UIParent)
AddonCompartmentFrame:SetSize(24, 24)
AddonCompartmentFrame:SetPoint("TOPLEFT", Minimap, "TOPLEFT", 6, -6)
AddonCompartmentFrame:Hide()
AddonCompartmentFrame.registeredAddons = {}

function AddonCompartmentFrame:RegisterAddon(addonData)
  tinsert(self.registeredAddons, addonData)
  self:Show()
end

function AddonCompartmentFrame:UpdateDisplay() end
