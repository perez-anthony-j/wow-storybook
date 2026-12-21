local addonName = ...
local issecret = issecretvalue
local getBuildInfo = GetBuildInfo
local frameEnumerator = EnumerateFrames
local db

local function plainNumber(value)
    return type(value) == "number" and not issecret(value)
end

local function say(text)
    print("|cff66ccffPreviewRecorder|r " .. text)
end

local function safeCall(object, method, ...)
    local fn = object[method]
    if type(fn) ~= "function" then return false end
    return pcall(fn, object, ...)
end

local function effectiveScale(object)
    local current = object
    while current do
        local ok, scale = safeCall(current, "GetEffectiveScale")
        if ok and plainNumber(scale) then return scale end
        local parentOk, parent = safeCall(current, "GetParent")
        current = parentOk and parent or nil
    end
    return 1
end

local function screenRect(object)
    local ok, left, bottom, width, height = safeCall(object, "GetRect")
    if not ok or not plainNumber(left) or not plainNumber(bottom) or not plainNumber(width) or not plainNumber(height) then return false end
    local factor = effectiveScale(object) / UIParent:GetEffectiveScale()
    return { left = left * factor, bottom = bottom * factor, width = width * factor, height = height * factor }
end

local function globalPath(object)
    local ok, name = safeCall(object, "GetName")
    if ok and type(name) == "string" and not issecret(name) and rawget(_G, name) == object then return name end
end

local function isForbidden(object)
    local ok, forbidden = safeCall(object, "IsForbidden")
    return ok and forbidden and true or false
end

local function collect(list, ...)
    local count = select("#", ...)
    for index = 1, count do list[index] = (select(index, ...)) end
end

local function listOf(object, method)
    local list = {}
    local ok = pcall(function() collect(list, object[method](object)) end)
    if not ok then return {} end
    return list
end

local function record(object, path, frames, visited)
    if visited[object] then return end
    visited[object] = true
    local forbidden = isForbidden(object)
    local objectTypeOk, objectType = safeCall(object, "GetObjectType")
    local shownOk, shown = safeCall(object, "IsShown")
    frames[#frames + 1] = {
        path = path,
        objectType = objectTypeOk and not issecret(objectType) and objectType or "Unknown",
        rect = (not forbidden) and screenRect(object) or false,
        shown = shownOk and shown and true or false,
    }
    if forbidden then return end
    for index, child in ipairs(listOf(object, "GetChildren")) do
        record(child, (globalPath(child)) or (path .. ".c" .. index), frames, visited)
    end
    for index, region in ipairs(listOf(object, "GetRegions")) do
        record(region, (globalPath(region)) or (path .. ".r" .. index), frames, visited)
    end
end

local function matchesAddon(name, addon)
    if name:sub(1, #addon):lower() ~= addon:lower() then return false end
    return #name == #addon or not name:sub(#addon + 1, #addon + 1):match("%l")
end

local function hasMatchingAncestor(frame, addon)
    local ok, parent = safeCall(frame, "GetParent")
    while ok and parent do
        local name = globalPath(parent)
        if name and matchesAddon(name, addon) then return true end
        ok, parent = safeCall(parent, "GetParent")
    end
    return false
end

local function discoverRoots(addon)
    local roots = {}
    local frame = frameEnumerator()
    while frame do
        local name = globalPath(frame)
        if name and matchesAddon(name, addon) and not hasMatchingAncestor(frame, addon) then
            roots[#roots + 1] = frame
        end
        frame = frameEnumerator(frame)
    end
    return roots
end

local function buildInfoString()
    local version, build = getBuildInfo()
    return tostring(version) .. "." .. tostring(build)
end

local function interfaceVersion()
    local _, _, _, toc = getBuildInfo()
    return toc
end

local function recordAddon(addon, story, rootNames)
    local roots = {}
    if #rootNames > 0 then
        for _, name in ipairs(rootNames) do
            local frame = rawget(_G, name)
            if type(frame) == "table" and type(frame.GetObjectType) == "function" then roots[#roots + 1] = frame
            else say("no global frame named " .. name) end
        end
    else
        roots = discoverRoots(addon)
    end
    if #roots == 0 then say("no root frames found for " .. addon) return end
    local frames, visited = {}, {}
    for _, root in ipairs(roots) do record(root, globalPath(root) or "?", frames, visited) end
    local result = {
        schemaVersion = 1,
        addon = addon,
        story = story,
        clientBuild = buildInfoString(),
        interfaceVersion = interfaceVersion(),
        screen = { width = UIParent:GetWidth(), height = UIParent:GetHeight() },
        uiScale = UIParent:GetEffectiveScale(),
        frames = frames,
    }
    db.recordings[addon] = db.recordings[addon] or {}
    db.recordings[addon][story] = result
    say(("recorded %d frames for %s / %s at screen %.0fx%.0f, UI scale %.3f. Written to disk on /reload or logout."):format(#frames, addon, story, result.screen.width, result.screen.height, result.uiScale))
end

local function listRecordings()
    local any = false
    for addon, stories in pairs(db.recordings) do
        for story, result in pairs(stories) do
            any = true
            say(("%s / %s: %d frames, build %s"):format(addon, story, #result.frames, tostring(result.clientBuild)))
        end
    end
    if not any then say("no recordings stored") end
end

local commands = {
    list = listRecordings,
    clear = function() db.recordings = {} say("recordings cleared") end,
}

local function dispatch(message)
    if not db then say("saved variables not loaded yet") return end
    local words = {}
    for word in message:gmatch("%S+") do words[#words + 1] = word end
    local handler = commands[(words[1] or ""):lower()]
    if handler then handler() return end
    if #words < 2 then
        say("usage: /previewrecord <AddonName> <storyName> [RootFrameName ...]")
        say("       /previewrecord list | clear")
        return
    end
    recordAddon(words[1], words[2], { select(3, unpack(words)) })
end

local loader = CreateFrame("Frame")
loader:RegisterEvent("ADDON_LOADED")
loader:SetScript("OnEvent", function(self, event, loadedName)
    if loadedName ~= addonName then return end
    PreviewRecorderDB = PreviewRecorderDB or {}
    PreviewRecorderDB.recordings = PreviewRecorderDB.recordings or {}
    db = PreviewRecorderDB
    self:UnregisterEvent("ADDON_LOADED")
end)

SLASH_PREVIEWRECORD1 = "/previewrecord"
SlashCmdList.PREVIEWRECORD = dispatch
