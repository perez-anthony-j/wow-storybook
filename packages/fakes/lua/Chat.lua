--- Chat. Messages sent to players or channels go nowhere, addon message
--- prefixes are remembered, and `DEFAULT_CHAT_FRAME` and `UIErrorsFrame` are
--- frames whose `AddMessage` discards the text: a 430 by 120 chat frame at
--- the bottom left of the screen and a 512 by 60 error frame below the top
--- edge.

local prefixes = {}

C_ChatInfo = {}

function C_ChatInfo.RegisterAddonMessagePrefix(prefix)
  if prefixes[prefix] then
    return 1
  end
  prefixes[prefix] = true
  return 0
end

function C_ChatInfo.IsAddonMessagePrefixRegistered(prefix)
  return prefixes[prefix] == true
end

function C_ChatInfo.SendAddonMessage()
  return 0
end

C_ChatInfo.SendAddonMessageLogged = C_ChatInfo.SendAddonMessage

function C_ChatInfo.SendChatMessage() end

function C_ChatInfo.InChatMessagingLockdown()
  return false
end

SendChatMessage = C_ChatInfo.SendChatMessage

local function addMessage() end

DEFAULT_CHAT_FRAME = CreateFrame("Frame", "ChatFrame1", UIParent)
DEFAULT_CHAT_FRAME.AddMessage = addMessage
DEFAULT_CHAT_FRAME:SetSize(430, 120)
DEFAULT_CHAT_FRAME:SetPoint("BOTTOMLEFT", UIParent, "BOTTOMLEFT", 32, 95)
SELECTED_CHAT_FRAME = DEFAULT_CHAT_FRAME

CreateFrame("Frame", "UIErrorsFrame", UIParent).AddMessage = addMessage
UIErrorsFrame:SetSize(512, 60)
UIErrorsFrame:SetPoint("TOP", UIParent, "TOP", 0, -122)

ChatFrameUtil = {}

function ChatFrameUtil.InsertLink()
  return false
end

function ChatFrameUtil.GetActiveWindow()
  return nil
end

function ChatFrameUtil.OpenChat() end

function ChatFrameUtil.SendTell() end

function ChatFrameUtil.AddMessageEventFilter() end

function ChatFrameUtil.RemoveMessageEventFilter() end

ChatEdit_InsertLink = ChatFrameUtil.InsertLink
ChatEdit_GetActiveWindow = ChatFrameUtil.GetActiveWindow
