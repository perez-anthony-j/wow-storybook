--- Classes and specializations. All thirteen classes are listed in class ID
--- order; specialization data covers the player's class, mage, whose active
--- specialization is the first, Arcane.

local CLASSES = { "WARRIOR", "PALADIN", "HUNTER", "ROGUE", "PRIEST", "DEATHKNIGHT", "SHAMAN", "MAGE", "WARLOCK", "MONK", "DRUID", "DEMONHUNTER", "EVOKER" }

local MAGE = 8

local SPECS = {
  { id = 62, name = "Arcane", description = "Manipulates raw Arcane magic, destroying enemies with overwhelming power.", icon = 135932 },
  { id = 63, name = "Fire", description = "Focuses the pure essence of Fire magic, assaulting enemies with combustive flames.", icon = 135810 },
  { id = 64, name = "Frost", description = "Freezes enemies in their tracks and shatters them with Frost magic.", icon = 135846 },
}

function GetNumClasses()
  return #CLASSES
end

function GetClassInfo(classID)
  local classFilename = CLASSES[classID]
  if classFilename then
    return LOCALIZED_CLASS_NAMES_MALE[classFilename], classFilename, classID
  end
  return nil
end

C_CreatureInfo = {}

function C_CreatureInfo.GetClassInfo(classID)
  local className, classFilename = GetClassInfo(classID)
  return className and { className = className, classFile = classFilename, classID = classID }
end

function GetSpecializationInfoForClassID(classID, index)
  local spec = classID == MAGE and SPECS[index]
  if spec then
    return spec.id, spec.name, spec.description, spec.icon, "DAMAGER", false, false, nil, nil
  end
  return nil
end

function GetSpecializationInfoByID(specID)
  for _, spec in ipairs(SPECS) do
    if spec.id == specID then
      return spec.id, spec.name, spec.description, spec.icon, "DAMAGER", CLASSES[MAGE], LOCALIZED_CLASS_NAMES_MALE[CLASSES[MAGE]]
    end
  end
  return nil
end

C_SpecializationInfo = {}

function C_SpecializationInfo.GetSpecialization()
  return 1
end

C_SpecializationInfo.GetActiveSpecGroup = C_SpecializationInfo.GetSpecialization

function C_SpecializationInfo.GetNumSpecializationsForClassID(classID)
  return classID == MAGE and #SPECS or 0
end

function C_SpecializationInfo.GetSpecializationInfo(specializationIndex)
  local spec = SPECS[specializationIndex]
  if spec then
    return spec.id, spec.name, spec.description, spec.icon, "DAMAGER", 4, 0, nil, 0, true
  end
  return nil
end
