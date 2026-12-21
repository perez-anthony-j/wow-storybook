--- Keyboard, mouse and cursor state: no key or button is held, the cursor
--- carries nothing and rests at the centre of the screen.

local RELEASED = {
  "IsShiftKeyDown",
  "IsControlKeyDown",
  "IsAltKeyDown",
  "IsMetaKeyDown",
  "IsLeftShiftKeyDown",
  "IsRightShiftKeyDown",
  "IsLeftControlKeyDown",
  "IsRightControlKeyDown",
  "IsLeftAltKeyDown",
  "IsRightAltKeyDown",
  "IsModifierKeyDown",
  "IsMouseButtonDown",
  "IsKeyDown",
  "IsModifiedClick",
  "IsMouselooking",
  "CursorHasItem",
}

for _, name in ipairs(RELEASED) do
  _G[name] = function()
    return false
  end
end

function GetCursorPosition()
  return UIParent:GetCenter()
end

function GetMouseFoci()
  return {}
end

function GetCurrentKeyBoardFocus()
  return nil
end

function GetCursorInfo()
  return nil
end

function ClearCursor() end

function DeleteCursorItem() end

function ResetCursor() end

function SetCursor()
  return true
end
