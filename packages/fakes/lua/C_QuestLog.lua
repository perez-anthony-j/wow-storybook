--- The quest log: empty, with no quest completed.

C_QuestLog = {}

function C_QuestLog.GetNumQuestLogEntries()
  return 0, 0
end

function C_QuestLog.GetInfo()
  return nil
end

function C_QuestLog.GetLogIndexForQuestID()
  return nil
end

function C_QuestLog.GetTitleForQuestID()
  return nil
end

function C_QuestLog.GetQuestObjectives()
  return {}
end

C_QuestLog.GetQuestsOnMap = C_QuestLog.GetQuestObjectives

function C_QuestLog.IsOnQuest()
  return false
end

C_QuestLog.IsComplete = C_QuestLog.IsOnQuest
C_QuestLog.IsQuestFlaggedCompleted = C_QuestLog.IsOnQuest
