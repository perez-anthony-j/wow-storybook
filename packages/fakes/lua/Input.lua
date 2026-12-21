--- Keyboard, mouse and cursor state the engine does not track: no key is
--- held and the cursor carries nothing. The pointer position, mouse buttons,
--- hovered frame and keyboard focus come from the engine.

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

function GetCursorInfo()
  return nil
end

function ClearCursor() end

function DeleteCursorItem() end

function ResetCursor() end

function SetCursor()
  return true
end
