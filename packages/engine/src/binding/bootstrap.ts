/**
 * Lua run once per preview, before any fake or addon file, with two host
 * functions: `output(line)` receives each `print` line and `report(message,
 * stack)` each error reaching the error handler. It defines `print` and
 * `SlashCmdList`, installs the error handler, and returns four functions for
 * the host: `findSlashCommand(command)`, which returns the `SlashCmdList`
 * handler one of whose `SLASH_<KEY><n>` globals equals the lower-cased
 * `command`, `callerStack()`, which returns the traceback of the Lua code
 * that called the host function now running, the `print` it defined, and
 * `callerFiles()`, which returns the file of each Lua level of that code's
 * whole stack, innermost first, one per line, as the traceback names them.
 */
export const PREVIEW_BOOTSTRAP_LUA = `
local output, report = ...
local G = _G
local select, tostring, pairs, rawget, concat, strlower = select, tostring, pairs, rawget, table.concat, string.lower
local gmatch, match, find = string.gmatch, string.match, string.find
local debugstack = debugstack

G.print = function(...)
  local parts = {}
  for index = 1, select("#", ...) do
    parts[index] = tostring((select(index, ...)))
  end
  output(concat(parts, " "))
end

seterrorhandler(function(message)
  report(tostring(message), debugstack(2))
end)

G.SlashCmdList = {}

local function findSlashCommand(command)
  for key, handler in pairs(G.SlashCmdList) do
    local index = 1
    local alias = rawget(G, "SLASH_" .. key .. index)
    while alias ~= nil do
      if strlower(alias) == command then
        return handler
      end
      index = index + 1
      alias = rawget(G, "SLASH_" .. key .. index)
    end
  end
end

local function callerStack()
  return debugstack(3)
end

local function callerFiles()
  local files, level = {}, 2
  while true do
    local stack, lines = debugstack(level), 0
    for line in gmatch(stack, "[^\\n]+") do
      if line == "\\t..." then
        break
      end
      lines = lines + 1
      local file = match(line, "^%s*(.-):%d+:")
      if file then
        files[#files + 1] = file
      end
    end
    if not find(stack, "\\n\\t...\\n", 1, true) then
      return concat(files, "\\n")
    end
    level = level + lines
  end
end

return findSlashCommand, callerStack, G.print, callerFiles
`;
