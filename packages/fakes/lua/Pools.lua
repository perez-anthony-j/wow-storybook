--- Object pools: `CreateObjectPool`, `CreateFramePool`, `CreateTexturePool`
--- and `CreateFontStringPool`. `Acquire` returns a released object or a new
--- one, with true as second value when it is new; a released object is
--- reset, by default hidden with its anchors cleared.

local Pool = {}

function Pool:Acquire()
  local object = tremove(self.inactive)
  local isNew = object == nil
  if isNew then
    object = self.create(self)
    self.reset(self, object, true)
  end
  self.active[object] = true
  self.numActive = self.numActive + 1
  return object, isNew
end

function Pool:Release(object)
  if not self.active[object] then
    return false
  end
  self.active[object] = nil
  self.numActive = self.numActive - 1
  tinsert(self.inactive, object)
  self.reset(self, object, false)
  return true
end

function Pool:ReleaseAll()
  for object in pairs(CopyTable(self.active, true)) do
    self:Release(object)
  end
end

function Pool:EnumerateActive()
  return pairs(self.active)
end

function Pool:GetNextActive(current)
  return (next(self.active, current))
end

function Pool:IsActive(object)
  return self.active[object] == true
end

function Pool:GetNumActive()
  return self.numActive
end

function Pool_HideAndClearAnchors(pool, region)
  region:Hide()
  region:ClearAllPoints()
end

function CreateObjectPool(createFunc, resetFunc)
  local pool = CreateFromMixins(Pool)
  pool.create, pool.reset, pool.active, pool.inactive, pool.numActive = createFunc, resetFunc or nop, {}, {}, 0
  return pool
end

function CreateFramePool(frameType, parent, template, resetFunc, forbidden, frameInitializer)
  return CreateObjectPool(function()
    local frame = CreateFrame(frameType, nil, parent, template)
    if frameInitializer then
      frameInitializer(frame)
    end
    return frame
  end, resetFunc or Pool_HideAndClearAnchors)
end

function CreateTexturePool(parent, layer, subLayer, template, resetFunc)
  return CreateObjectPool(function()
    return parent:CreateTexture(nil, layer, template, subLayer)
  end, resetFunc or Pool_HideAndClearAnchors)
end

function CreateFontStringPool(parent, layer, subLayer, template, resetFunc)
  return CreateObjectPool(function()
    return parent:CreateFontString(nil, layer, template)
  end, resetFunc or Pool_HideAndClearAnchors)
end
