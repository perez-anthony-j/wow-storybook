local addonName, ns = ...

function ns.BuildWindow()
  local window = CreateFrame("Frame", "WindowAddonFrame", UIParent)
  window:SetSize(300, 200)
  window:SetPoint("CENTER")
  local title = window:CreateFontString("WindowAddonTitle", "OVERLAY")
  title:SetFont("Fonts\\FRIZQT__.TTF", 12)
  title:SetText("Window")
  title:SetPoint("TOP", 0, -8)
  local body = CreateFrame("Frame", "WindowAddonBody", window)
  body:SetPoint("TOPLEFT", 8, -24)
  body:SetHeight(ns.bodyHeight)
  body:SetWidth(284)
  local footer = CreateFrame("Frame", "WindowAddonFooter", window)
  footer:SetPoint("BOTTOM")
end

ns.BuildWindow()
