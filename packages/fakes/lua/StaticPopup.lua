--- Static popups and UI panels. `StaticPopup_Show` shows a dialog frame for
--- an entry of `StaticPopupDialogs`: its formatted text and up to two
--- buttons, which run `OnAccept` or `OnCancel` and close it. A hidden dialog
--- is reused for the next entry shown. `ShowUIPanel` and `HideUIPanel` show and hide the frame.

local FONT = "Fonts\\FRIZQT__.TTF"

StaticPopupDialogs = {}
UISpecialFrames = {}

local dialogs = {}

local function createButton(dialog, point, handlerName)
  local button = CreateFrame("Button", nil, dialog)
  button:SetSize(120, 22)
  button:SetPoint(point, dialog, "BOTTOM", 0, 16)
  button.Text = button:CreateFontString(nil, "ARTWORK")
  button.Text:SetFont(FONT, 12, "")
  button.Text:SetPoint("CENTER")
  local background = button:CreateTexture(nil, "BACKGROUND")
  background:SetAllPoints()
  background:SetColorTexture(0.5, 0.1, 0.1, 1)
  button:SetScript("OnClick", function()
    local handler = StaticPopupDialogs[dialog.which][handlerName]
    if handler then
      handler(dialog, dialog.data, dialog.data2)
    end
    dialog:Hide()
  end)
  return button
end

local function createDialog()
  local dialog = CreateFrame("Frame", "StaticPopup" .. #dialogs + 1, UIParent)
  dialog:SetSize(320, 96)
  dialog:SetPoint("TOP", UIParent, "TOP", 0, -135 - 100 * #dialogs)
  dialog:SetFrameStrata("DIALOG")
  dialog:Hide()
  local background = dialog:CreateTexture(nil, "BACKGROUND")
  background:SetAllPoints()
  background:SetColorTexture(0.05, 0.05, 0.08, 0.92)
  dialog.Text = dialog:CreateFontString(nil, "ARTWORK")
  dialog.Text:SetFont(FONT, 12, "")
  dialog.Text:SetPoint("TOP", dialog, "TOP", 0, -16)
  dialog.Text:SetWidth(290)
  dialog.text = dialog.Text
  dialog.button1 = createButton(dialog, "BOTTOMRIGHT", "OnAccept")
  dialog.button2 = createButton(dialog, "BOTTOMLEFT", "OnCancel")
  dialog.editBox = CreateFrame("EditBox", nil, dialog)
  dialog.editBox:Hide()
  dialog:SetScript("OnHide", function()
    local info = StaticPopupDialogs[dialog.which]
    if info.OnHide then
      info.OnHide(dialog, dialog.data)
    end
  end)
  function dialog:GetButton1()
    return self.button1
  end
  function dialog:GetButton2()
    return self.button2
  end
  function dialog:GetEditBox()
    return self.editBox
  end
  function dialog:GetTextFontString()
    return self.Text
  end
  tinsert(dialogs, dialog)
  return dialog
end

function StaticPopup_Visible(which)
  for _, dialog in ipairs(dialogs) do
    if dialog.which == which and dialog:IsShown() then
      return dialog:GetName(), dialog
    end
  end
  return nil
end

function StaticPopup_Show(which, textArg1, textArg2, data)
  local info = StaticPopupDialogs[which]
  if not info then
    return nil
  end
  local _, dialog = StaticPopup_Visible(which)
  if not dialog then
    for _, candidate in ipairs(dialogs) do
      if not candidate:IsShown() then
        dialog = candidate
        break
      end
    end
  end
  dialog = dialog or createDialog()
  dialog:Hide()
  dialog.which, dialog.data, dialog.data2 = which, data, nil
  dialog.Text:SetText(format(info.text or "", textArg1 or "", textArg2 or ""))
  dialog.button1.Text:SetText(info.button1 or "")
  dialog.button1:SetShown(info.button1 ~= nil)
  dialog.button2.Text:SetText(info.button2 or "")
  dialog.button2:SetShown(info.button2 ~= nil)
  dialog.editBox:SetShown(info.hasEditBox == true)
  dialog:Show()
  if info.OnShow then
    info.OnShow(dialog, data)
  end
  return dialog
end

function StaticPopup_Hide(which)
  local _, dialog = StaticPopup_Visible(which)
  if dialog then
    dialog:Hide()
  end
end

function ShowUIPanel(frame)
  frame:Show()
end

function HideUIPanel(frame)
  frame:Hide()
end
