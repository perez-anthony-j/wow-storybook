--- Hyperlink clicks. `SetItemRef` shows item and spell links in
--- `ItemRefTooltip` and announces every link on `EventRegistry` as
--- "SetItemRef".

function SetItemRef(link, text, button, chatFrame)
  if strmatch(link, "^item:") or strmatch(link, "^spell:") then
    ItemRefTooltip:SetOwner(UIParent, "ANCHOR_PRESERVE")
    ItemRefTooltip:SetHyperlink(link)
  end
  EventRegistry:TriggerEvent("SetItemRef", link, text, button, chatFrame)
end
