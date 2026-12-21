--- Sound playback. Nothing is audible; every play call reports that the
--- sound started and hands back a new handle.

local lastHandle = 0

function PlaySoundFile()
  lastHandle = lastHandle + 1
  return true, lastHandle
end

function StopSound() end
