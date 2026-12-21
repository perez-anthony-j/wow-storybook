--- Global constants and the localized strings addons read most, each string
--- kept when the client's global strings already define it: the project
--- identifiers of the classic clients, party and chat window counts, and
--- `GetText`, which picks a string's `_FEMALE` form for gender 3 when there
--- is one. `RegisterStaticConstants` takes a table and does nothing with it.

WOW_PROJECT_BURNING_CRUSADE_CLASSIC = 5
WOW_PROJECT_WRATH_CLASSIC = 11
WOW_PROJECT_CATACLYSM_CLASSIC = 14
WOW_PROJECT_MISTS_CLASSIC = 19
MAX_PARTY_MEMBERS = 4
NUM_CHAT_WINDOWS = 10

ACCEPT = ACCEPT or "Accept"
CANCEL = CANCEL or "Cancel"
CLOSE = CLOSE or "Close"
OKAY = OKAY or "Okay"
YES = YES or "Yes"
NO = NO or "No"
NONE = NONE or "None"
UNKNOWN = UNKNOWN or "Unknown"
UNKNOWNOBJECT = UNKNOWNOBJECT or "Unknown"
ENABLE = ENABLE or "Enable"
DISABLE = DISABLE or "Disable"
DEFAULTS = DEFAULTS or "Defaults"
SAVE = SAVE or "Save"
DELETE = DELETE or "Delete"
RESET = RESET or "Reset"
SEARCH = SEARCH or "Search"
SETTINGS = SETTINGS or "Options"
ADDONS = ADDONS or "AddOns"

function GetText(token, gender)
  return gender == 3 and _G[token .. "_FEMALE"] or _G[token]
end

function RegisterStaticConstants() end
