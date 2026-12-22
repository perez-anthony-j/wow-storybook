--- The Settings API for addon option panels. Categories, layouts, settings
--- and initializers are plain objects that remember what they were given.
--- A setting reads and writes its backing table or proxy functions and
--- calls its value-changed callbacks. `SettingsPanel` is a hidden frame;
--- `Settings.OpenToCategory` shows it with the category's canvas frame
--- filling its canvas. Vertical-layout controls are recorded, not drawn.

local categories = {}
local currentCategory
local settings = {}
local changeCallbacks = {}

Settings = {
  VarType = { Boolean = "boolean", String = "string", Number = "number" },
  Default = { True = true, False = false },
  CategorySet = { Game = 1, AddOns = 2 },
}

MinimalSliderWithSteppersMixin = {
  Label = { Left = 1, Right = 2, Top = 3, Min = 4, Max = 5 },
}

CreateFrame("Frame", "SettingsPanel", UIParent)
SettingsPanel:SetSize(920, 724)
SettingsPanel:SetPoint("CENTER")
SettingsPanel:SetFrameStrata("HIGH")
SettingsPanel:Hide()
SettingsPanel.Container = CreateFrame("Frame", nil, SettingsPanel)
SettingsPanel.Container:SetPoint("TOPLEFT", SettingsPanel, "TOPLEFT", 17, -64)
SettingsPanel.Container:SetPoint("BOTTOMRIGHT", SettingsPanel, "BOTTOMRIGHT", -17, 44)
SettingsPanel.Container.SettingsCanvas = CreateFrame("Frame", nil, SettingsPanel.Container)
SettingsPanel.Container.SettingsCanvas:SetPoint("TOPLEFT", SettingsPanel.Container, "TOPLEFT", 207, 0)
SettingsPanel.Container.SettingsCanvas:SetPoint("BOTTOMRIGHT")

local panelBackground = SettingsPanel:CreateTexture(nil, "BACKGROUND")
panelBackground:SetAllPoints()
panelBackground:SetColorTexture(0.05, 0.05, 0.08, 0.92)

local Category = {}

function Category:GetID()
  return self.ID
end

function Category:GetName()
  return self.name
end

function Category:SetName(name)
  self.name = name
end

function Category:GetParentCategory()
  return self.parentCategory
end

function Category:HasParentCategory()
  return self.parentCategory ~= nil
end

function Category:GetSubcategories()
  return self.subcategories
end

function Category:HasSubcategories()
  return #self.subcategories > 0
end

local Layout = {}

function Layout:IsVerticalLayout()
  return self.frame == nil
end

function Layout:GetFrame()
  return self.frame
end

function Layout:AddInitializer(initializer)
  tinsert(self.initializers, initializer)
end

function Layout:GetInitializers()
  return self.initializers
end

function Layout:AddAnchorPoint(point, x, y)
  tinsert(self.anchorPoints, { p = point, x = x, y = y })
end

function Layout:GetAnchorPoints()
  return self.anchorPoints
end

local function registerCategory(name, parentCategory, frame)
  local category = CreateFromMixins(Category)
  local layout = CreateFromMixins(Layout)
  category.ID, category.name, category.parentCategory, category.subcategories, category.layout = #categories + 1, name, parentCategory, {}, layout
  layout.frame, layout.initializers, layout.anchorPoints = frame, {}, {}
  tinsert(categories, category)
  if parentCategory then
    tinsert(parentCategory.subcategories, category)
  end
  return category, layout
end

function Settings.RegisterCanvasLayoutCategory(frame, name)
  return registerCategory(name, nil, frame)
end

function Settings.RegisterCanvasLayoutSubcategory(parentCategory, frame, name)
  return registerCategory(name, parentCategory, frame)
end

function Settings.RegisterVerticalLayoutCategory(name)
  return registerCategory(name, nil, nil)
end

function Settings.RegisterVerticalLayoutSubcategory(parentCategory, name)
  return registerCategory(name, parentCategory, nil)
end

function Settings.RegisterAddOnCategory() end

function Settings.GetCategory(categoryID)
  for _, category in ipairs(categories) do
    if category.ID == categoryID or category.name == categoryID then
      return category
    end
  end
  return nil
end

function Settings.OpenToCategory(categoryID)
  local category = Settings.GetCategory(categoryID)
  if not category then
    return false
  end
  local previous, frame = currentCategory and currentCategory.layout.frame, category.layout.frame
  if previous then
    previous:SetParent(nil)
    previous:ClearAllPoints()
    previous:Hide()
  end
  currentCategory = category
  SettingsPanel:Show()
  if frame then
    frame:SetParent(SettingsPanel.Container.SettingsCanvas)
    frame:ClearAllPoints()
    frame:SetAllPoints(SettingsPanel.Container.SettingsCanvas)
    frame:Show()
  end
  return true
end

local Setting = {}

function Setting:GetName()
  return self.name
end

function Setting:GetVariable()
  return self.variable
end

function Setting:GetVariableType()
  return self.variableType
end

function Setting:GetDefaultValue()
  return self.defaultValue
end

function Setting:GetValue()
  return self.getValue()
end

function Setting:SetValue(value)
  if self.getValue() ~= value then
    self.setValue(value)
    self:NotifyUpdate()
  end
end

function Setting:SetValueToDefault()
  self:SetValue(self.defaultValue)
end

function Setting:NotifyUpdate()
  local value = self.getValue()
  if self.valueChangedCallback then
    self.valueChangedCallback(self, value)
  end
  for _, entry in ipairs(changeCallbacks[self.variable] or {}) do
    entry.callback(entry.owner, self, value)
  end
end

function Setting:SetValueChangedCallback(callback)
  self.valueChangedCallback = callback
end

local function registerSetting(variable, variableType, name, defaultValue, getValue, setValue)
  local setting = CreateFromMixins(Setting)
  setting.variable, setting.variableType, setting.name, setting.defaultValue, setting.getValue, setting.setValue = variable, variableType, name, defaultValue, getValue, setValue
  settings[variable] = setting
  return setting
end

function Settings.RegisterAddOnSetting(category, variable, variableKey, variableTbl, variableType, name, defaultValue)
  if variableTbl[variableKey] == nil then
    variableTbl[variableKey] = defaultValue
  end
  return registerSetting(variable, variableType, name, defaultValue, function()
    return variableTbl[variableKey]
  end, function(value)
    variableTbl[variableKey] = value
  end)
end

function Settings.RegisterProxySetting(category, variable, variableType, name, defaultValue, getValue, setValue)
  return registerSetting(variable, variableType, name, defaultValue, getValue, setValue)
end

function Settings.GetSetting(variable)
  return settings[variable]
end

function Settings.GetValue(variable)
  return settings[variable]:GetValue()
end

function Settings.SetValue(variable, value)
  settings[variable]:SetValue(value)
end

function Settings.NotifyUpdate(variable)
  settings[variable]:NotifyUpdate()
end

function Settings.SetOnValueChangedCallback(variable, callback, owner)
  changeCallbacks[variable] = changeCallbacks[variable] or {}
  tinsert(changeCallbacks[variable], { callback = callback, owner = owner })
end

local Initializer = {}

function Initializer:GetData()
  return self.data
end

function Initializer:GetSetting()
  return self.data.setting
end

function Initializer:GetName()
  return self.data.name
end

function Initializer:GetTooltip()
  return self.data.tooltip
end

function Initializer:GetOptions()
  return self.data.options
end

function Initializer:SetParentInitializer(parentInitializer, modifyPredicate)
  self.parentInitializer = parentInitializer
  if modifyPredicate then
    self:AddModifyPredicate(modifyPredicate)
  end
end

function Initializer:GetParentInitializer()
  return self.parentInitializer
end

function Initializer:AddModifyPredicate(predicate)
  tinsert(self.modifyPredicates, predicate)
end

function Initializer:AddShownPredicate(predicate)
  tinsert(self.shownPredicates, predicate)
end

function Initializer:AddSearchTags(...)
  for index = 1, select("#", ...) do
    tinsert(self.searchTags, (select(index, ...)))
  end
end

function Initializer:Indent()
  self.indent = 15
end

function Settings.CreateElementInitializer(frameTemplate, data)
  local initializer = CreateFromMixins(Initializer)
  initializer.frameTemplate, initializer.data, initializer.modifyPredicates, initializer.shownPredicates, initializer.searchTags = frameTemplate, data, {}, {}, {}
  return initializer
end

function Settings.CreateSettingInitializerData(setting, options, tooltip)
  return { setting = setting, name = setting:GetName(), options = options, tooltip = tooltip }
end

local CONTROL_TEMPLATES = {
  Checkbox = "SettingsCheckboxControlTemplate",
  Slider = "SettingsSliderControlTemplate",
  Dropdown = "SettingsDropdownControlTemplate",
}

for control, template in pairs(CONTROL_TEMPLATES) do
  Settings["Create" .. control .. "Initializer"] = function(setting, options, tooltip)
    return Settings.CreateElementInitializer(template, Settings.CreateSettingInitializerData(setting, options, tooltip))
  end
end

function CreateSettingsListSectionHeaderInitializer(name, tooltip)
  return Settings.CreateElementInitializer("SettingsListSectionHeaderTemplate", { name = name, tooltip = tooltip })
end

function CreateSettingsButtonInitializer(name, buttonText, buttonClick, tooltip, addSearchTags)
  local initializer = Settings.CreateElementInitializer("SettingButtonControlTemplate", { name = name, buttonText = buttonText, buttonClick = buttonClick, tooltip = tooltip })
  if addSearchTags then
    initializer:AddSearchTags(name, buttonText)
  end
  return initializer
end

function Settings.RegisterInitializer(category, initializer)
  category.layout:AddInitializer(initializer)
end

function Settings.CreateCheckbox(category, setting, tooltip)
  local initializer = Settings.CreateCheckboxInitializer(setting, nil, tooltip)
  Settings.RegisterInitializer(category, initializer)
  return initializer
end

function Settings.CreateSlider(category, setting, options, tooltip)
  local initializer = Settings.CreateSliderInitializer(setting, options, tooltip)
  Settings.RegisterInitializer(category, initializer)
  return initializer
end

function Settings.CreateDropdown(category, setting, options, tooltip)
  local initializer = Settings.CreateDropdownInitializer(setting, options, tooltip)
  Settings.RegisterInitializer(category, initializer)
  return initializer
end

local SliderOptions = {}

function SliderOptions:SetLabelFormatter(labelType, formatter)
  self.formatters[labelType] = formatter
end

function Settings.CreateSliderOptions(minValue, maxValue, rate)
  local options = CreateFromMixins(SliderOptions)
  options.minValue, options.maxValue, options.steps, options.formatters = minValue or 0, maxValue or 1, rate and ((maxValue or 1) - (minValue or 0)) / rate or 100, {}
  return options
end

local ControlTextContainer = {}

function ControlTextContainer:GetData()
  return self.data
end

function ControlTextContainer:Add(value, label, tooltip)
  local entry = { value = value, label = label, tooltip = tooltip, text = label, controlType = 1 }
  tinsert(self.data, entry)
  return entry
end

function Settings.CreateControlTextContainer()
  local container = CreateFromMixins(ControlTextContainer)
  container.data = {}
  return container
end
