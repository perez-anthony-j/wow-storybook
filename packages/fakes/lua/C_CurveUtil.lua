--- `C_CurveUtil.CreateCurve`: curve objects that keep their points sorted
--- by x and evaluate linearly, in steps, or along a cosine between them.
--- Outside its points a curve holds the nearest point's y; a curve without
--- points evaluates to 0.

local CurveMixin = {}

local function sortPoints(points)
  table.sort(points, function(left, right) return left.x < right.x end)
end

function CurveMixin:SetType(curveType)
  self.curveType = curveType
end

function CurveMixin:GetType()
  return self.curveType
end

function CurveMixin:HasSecretValues()
  return false
end

function CurveMixin:AddPoint(x, y)
  self.points[#self.points + 1] = { x = x, y = y }
  sortPoints(self.points)
end

function CurveMixin:SetPoints(points)
  self.points = {}
  for index, point in ipairs(points) do
    self.points[index] = { x = point.x, y = point.y }
  end
  sortPoints(self.points)
end

function CurveMixin:ClearPoints()
  self.points = {}
end

function CurveMixin:SetToDefaults()
  self.points = {}
  self.curveType = Enum.LuaCurveType.Linear
end

function CurveMixin:RemovePoint(index)
  table.remove(self.points, index)
end

function CurveMixin:GetPointCount()
  return #self.points
end

function CurveMixin:GetPoint(index)
  local point = self.points[index]
  return point and CreateVector2D(point.x, point.y)
end

function CurveMixin:GetPoints()
  local points = {}
  for index, point in ipairs(self.points) do
    points[index] = CreateVector2D(point.x, point.y)
  end
  return points
end

function CurveMixin:Copy()
  local copy = C_CurveUtil.CreateCurve()
  copy:SetType(self.curveType)
  copy:SetPoints(self.points)
  return copy
end

function CurveMixin:Evaluate(x)
  local points = self.points
  local count = #points
  if count == 0 then
    return 0
  end
  if x <= points[1].x then
    return points[1].y
  end
  if x >= points[count].x then
    return points[count].y
  end
  for index = 2, count do
    local left, right = points[index - 1], points[index]
    if x < right.x then
      local t = (x - left.x) / (right.x - left.x)
      if self.curveType == Enum.LuaCurveType.Step then
        return left.y
      elseif self.curveType == Enum.LuaCurveType.Cosine then
        t = (1 - math.cos(t * math.pi)) / 2
      end
      return left.y + (right.y - left.y) * t
    end
  end
end

C_CurveUtil = {}

function C_CurveUtil.CreateCurve()
  local curve = Mixin({ points = {} }, CurveMixin)
  curve:SetType(Enum.LuaCurveType.Linear)
  return curve
end
