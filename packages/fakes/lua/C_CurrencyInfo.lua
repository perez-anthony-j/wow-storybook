--- Currencies and money text. No currency is known and the currency list is
--- empty; the coin formatters work for any amount of copper. Also defines
--- `GetMoneyString`.

local GOLD = "|TInterface\\MoneyFrame\\UI-GoldIcon:0:0:2:0|t"
local SILVER = "|TInterface\\MoneyFrame\\UI-SilverIcon:0:0:2:0|t"
local COPPER = "|TInterface\\MoneyFrame\\UI-CopperIcon:0:0:2:0|t"

local function coins(amount, gold, silver, copper, separator)
  local parts = {}
  if amount >= 10000 then
    parts[#parts + 1] = BreakUpLargeNumbers(floor(amount / 10000)) .. gold
  end
  if amount >= 100 and floor(amount / 100) % 100 > 0 then
    parts[#parts + 1] = floor(amount / 100) % 100 .. silver
  end
  if amount % 100 > 0 or amount < 100 then
    parts[#parts + 1] = amount % 100 .. copper
  end
  return table.concat(parts, separator)
end

C_CurrencyInfo = {}

function C_CurrencyInfo.GetCoinTextureString(amount)
  return coins(amount, GOLD, SILVER, COPPER, " ")
end

function C_CurrencyInfo.GetCoinText(amount, separator)
  return coins(amount, " Gold", " Silver", " Copper", separator or ", ")
end

function C_CurrencyInfo.GetCurrencyInfo()
  return nil
end

function C_CurrencyInfo.GetCurrencyListSize()
  return 0
end

function C_CurrencyInfo.GetCurrencyListInfo()
  return nil
end

function C_CurrencyInfo.GetCurrencyListLink()
  return nil
end

function C_CurrencyInfo.GetCurrencyIDFromLink(currencyLink)
  return tonumber(strmatch(currencyLink, "currency:(%d+)")) or 0
end

function GetMoneyString(money)
  return C_CurrencyInfo.GetCoinTextureString(money)
end
