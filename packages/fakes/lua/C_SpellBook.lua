--- The spell book: one empty "General" skill line, no known spells and no
--- pet. Also defines the bare `IsPlayerSpell`.

C_SpellBook = {}

function C_SpellBook.GetNumSpellBookSkillLines()
  return 1
end

function C_SpellBook.GetSpellBookSkillLineInfo(skillLineIndex)
  if skillLineIndex == 1 then
    return { name = "General", iconID = 136243, itemIndexOffset = 0, numSpellBookItems = 0, isGuild = false, shouldHide = false }
  end
  return nil
end

function C_SpellBook.GetSpellBookItemInfo()
  return nil
end

function C_SpellBook.GetSpellBookItemType()
  return nil
end

function C_SpellBook.GetSpellBookItemName()
  return nil
end

function C_SpellBook.HasPetSpells()
  return nil
end

function C_SpellBook.FindSpellOverrideByID(spellID)
  return spellID
end

function C_SpellBook.IsSpellKnown()
  return false
end

C_SpellBook.IsSpellInSpellBook = C_SpellBook.IsSpellKnown
C_SpellBook.IsSpellKnownOrInSpellBook = C_SpellBook.IsSpellKnown
IsPlayerSpell = C_SpellBook.IsSpellKnown
