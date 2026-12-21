--- Sound playback. Nothing is audible; every play call reports that the
--- sound started and hands back a new handle. `SOUNDKIT` holds the kits
--- addons play most.

SOUNDKIT = {
  GS_TITLE_OPTION_EXIT = 799,
  IG_SPELLBOOK_OPEN = 829,
  IG_ABILITY_PAGE_TURN = 836,
  IG_CHARACTER_INFO_OPEN = 839,
  IG_CHARACTER_INFO_CLOSE = 840,
  IG_CHARACTER_INFO_TAB = 841,
  IG_MAINMENU_OPEN = 850,
  IG_MAINMENU_CLOSE = 851,
  IG_MAINMENU_OPTION = 852,
  IG_MAINMENU_OPTION_CHECKBOX_ON = 856,
  IG_MAINMENU_OPTION_CHECKBOX_OFF = 857,
  IG_QUEST_LIST_COMPLETE = 878,
  IG_PLAYER_INVITE = 880,
  U_CHAT_SCROLL_BUTTON = 1115,
  TELL_MESSAGE = 3081,
  MAP_PING = 3175,
  RAID_WARNING = 8959,
  READY_CHECK = 8960,
}

local lastHandle = 0

function PlaySound()
  lastHandle = lastHandle + 1
  return true, lastHandle
end

PlaySoundFile = PlaySound

function StopSound() end
