import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { FrameNode } from "@wow-storybook/contracts";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createLuaRuntime, fakeTextMeasurer, startPreview, type WowLuaRuntime } from "@wow-storybook/engine";
import { memoryFiles } from "../../engine/test/fixtures/files.ts";

const FAKES_DIRECTORY = join(import.meta.dirname, "../lua");

const TOC = "## Interface: 16001\nCore.lua";

const PRELUDE = [
  "local addonName, ns = ...",
  "local function types(...)",
  "  local names = {}",
  "  for index = 1, select('#', ...) do names[index] = type((select(index, ...))) end",
  "  return table.concat(names, ' ')",
  "end",
  "local function count(...) return select('#', ...) end",
].join("\n");

const STAND_INS = "__fakes__/FrameXML/";

let lua: WowLuaRuntime;
let fakeNames: string[];
let fakes: Record<string, string>;

beforeAll(async () => {
  fakeNames = (await readdir(FAKES_DIRECTORY, { recursive: true })).filter((name) => name.endsWith(".lua")).sort();
  const sources = await Promise.all(fakeNames.map((name) => readFile(join(FAKES_DIRECTORY, name), "utf8")));
  fakes = Object.fromEntries(fakeNames.map((name, index) => [`__fakes__/${name}`, sources[index] ?? ""]));
});

beforeEach(async () => {
  lua = await createLuaRuntime();
});

afterEach(() => {
  lua.close();
});

function preview(shipped: Record<string, string>, lines: readonly string[], story: readonly string[] = []) {
  const files = { ...shipped, "MyAddon/MyAddon.toc": TOC, "MyAddon/Core.lua": [PRELUDE, ...lines].join("\n"), "MyAddon/stories/run.story.lua": story.join("\n") };
  return startPreview({ lua, files: memoryFiles(files), measurer: fakeTextMeasurer, addon: "MyAddon", story: "run" });
}

/** Runs `lines` as the addon's only file with every shipped fake loaded and returns what it printed. */
async function printed(...lines: string[]): Promise<readonly string[]> {
  const session = await preview(fakes, lines);
  expect(session.result().errors).toEqual([]);
  return session.printed;
}

function named(nodes: readonly FrameNode[], name: string): FrameNode | undefined {
  return nodes.find((node) => node.name === name);
}

describe("shipped fakes", () => {
  it("load together without errors", async () => {
    expect(fakeNames.length).toBeGreaterThanOrEqual(15);
    const session = await preview(fakes, []);
    expect(session.result().errors).toEqual([]);
  });

  it("each load without the others, a stand-in for the client's FrameXML with only the C API fakes beside it", async () => {
    const cApi = Object.fromEntries(Object.entries(fakes).filter(([path]) => !path.startsWith(STAND_INS)));
    for (const [path, source] of Object.entries(fakes)) {
      const runtime = await createLuaRuntime();
      const files = memoryFiles({ ...(path.startsWith(STAND_INS) ? cApi : {}), [path]: source, "MyAddon/MyAddon.toc": TOC, "MyAddon/Core.lua": "" });
      const session = await startPreview({ lua: runtime, files, measurer: fakeTextMeasurer, addon: "MyAddon", story: null });
      expect(session.result().errors, path).toEqual([]);
      runtime.close();
    }
  });
});

describe("Settings", () => {
  it("registers a canvas category and opens it inside SettingsPanel", async () => {
    const session = await preview(fakes, [
      "local panel = CreateFrame('Frame', 'MyAddonOptions')",
      "panel:Hide()",
      "local category, layout = Settings.RegisterCanvasLayoutCategory(panel, 'My Addon')",
      "Settings.RegisterAddOnCategory(category)",
      "local sub = Settings.RegisterCanvasLayoutSubcategory(category, CreateFrame('Frame'), 'Profiles')",
      "print(types(category:GetID(), category:GetName(), layout), category:GetName(), sub:GetParentCategory() == category)",
      "print(Settings.GetCategory(category:GetID()) == category, SettingsPanel:IsShown(), Settings.OpenToCategory(category:GetID()))",
      "print(SettingsPanel:IsShown(), panel:IsVisible(), panel:GetParent() == SettingsPanel.Container.SettingsCanvas)",
    ]);
    expect(session.result().errors).toEqual([]);
    expect(session.printed).toEqual(["number string table My Addon true", "true false true", "true true true"]);
    expect(named(session.result().snapshot.nodes, "MyAddonOptions")).toMatchObject({ visible: true, rect: { width: 679, height: 616 } });
  });

  it("keeps an addon setting in its table and reports changes", async () => {
    expect(
      await printed(
        "local db = {}",
        "local category = Settings.RegisterVerticalLayoutCategory('My Addon')",
        "local setting = Settings.RegisterAddOnSetting(category, 'MYADDON_ENABLED', 'enabled', db, Settings.VarType.Boolean, 'Enabled', Settings.Default.True)",
        "setting:SetValueChangedCallback(function(changed, value) print('changed', changed == setting, value) end)",
        "Settings.SetOnValueChangedCallback('MYADDON_ENABLED', function(owner, changed, value) print('global', owner, changed == setting, value) end, 'me')",
        "local initializer = Settings.CreateCheckbox(category, setting, 'Tooltip')",
        "Settings.RegisterAddOnCategory(category)",
        "print(db.enabled, setting:GetValue(), setting:GetVariable(), initializer:GetSetting() == setting)",
        "setting:SetValue(false)",
        "print(db.enabled, Settings.GetValue('MYADDON_ENABLED'), Settings.GetSetting('MYADDON_ENABLED') == setting)",
      ),
    ).toEqual(["true true MYADDON_ENABLED true", "changed true false", "global me true false", "false false true"]);
  });

  it("builds proxy settings, sliders and dropdowns", async () => {
    expect(
      await printed(
        "local value = 5",
        "local category = Settings.RegisterVerticalLayoutCategory('My Addon')",
        "local setting = Settings.RegisterProxySetting(category, 'MYADDON_SCALE', Settings.VarType.Number, 'Scale', 5, function() return value end, function(new) value = new end)",
        "local options = Settings.CreateSliderOptions(1, 10, 1)",
        "options:SetLabelFormatter(MinimalSliderWithSteppersMixin.Label.Right, function(v) return v end)",
        "local slider = Settings.CreateSlider(category, setting, options, 'Tooltip')",
        "local container = Settings.CreateControlTextContainer()",
        "container:Add(1, 'One')",
        "container:Add(2, 'Two')",
        "local dropdown = Settings.CreateDropdown(category, setting, function() return container:GetData() end, 'Tooltip')",
        "dropdown:SetParentInitializer(slider)",
        "setting:SetValue(7)",
        "print(value, setting:GetValue(), #container:GetData(), slider:GetOptions() == options, dropdown:GetParentInitializer() == slider)",
        "local layout = select(2, Settings.RegisterVerticalLayoutSubcategory(category, 'More'))",
        "layout:AddInitializer(CreateSettingsListSectionHeaderInitializer('Section'))",
        "layout:AddInitializer(CreateSettingsButtonInitializer('Reset', 'Reset now', function() end, 'Tooltip', true))",
        "print(#layout:GetInitializers(), layout:IsVerticalLayout(), layout:GetInitializers()[1]:GetName(), layout:GetInitializers()[2]:GetData().buttonText)",
      ),
    ).toEqual(["7 7 2 true true", "2 true Section Reset now"]);
  });
});

describe("C_CVar", () => {
  it("returns what was set, as a string, under any letter case", async () => {
    expect(
      await printed(
        "print(types(C_CVar.GetCVar('autoLootDefault'), C_CVar.GetCVar('noSuchVariable')), C_CVar.GetCVar('autoLootDefault'))",
        "print(types(C_CVar.SetCVar('autoLootDefault', 1)), C_CVar.GetCVar('AUTOLOOTDEFAULT'), GetCVar('autoLootDefault'), GetCVarBool('autoLootDefault'))",
        "SetCVar('myAddonVariable', 'on')",
        "print(GetCVar('myaddonvariable'), C_CVar.GetCVarBool('myAddonVariable'), C_CVar.GetCVarBool('noSuchVariable'), GetCVarDefault('autoLootDefault'))",
        "print(types(C_CVar.GetCVarInfo('autoLootDefault')))",
      ),
    ).toEqual(["string nil 0", "boolean 1 1 true", "on false nil 0", "string string boolean boolean boolean boolean boolean"]);
  });

  it("holds the text scale variables at their defaults", async () => {
    expect(await printed("print(GetCVar('userFontScale'), C_CVar.GetCVarDefault('userFontScaleGlue'))")).toEqual(["1 1"]);
  });

  it("fires CVAR_UPDATE on a set", async () => {
    expect(
      await printed(
        "local frame = CreateFrame('Frame')",
        "frame:RegisterEvent('CVAR_UPDATE')",
        "frame:SetScript('OnEvent', function(self, event, name, value) print(event, name, value) end)",
        "C_CVar.SetCVar('Sound_EnableSFX', '0')",
      ),
    ).toEqual(["CVAR_UPDATE Sound_EnableSFX 0"]);
  });
});

describe("client constants and strings", () => {
  it("give the inventory constants the client's FrameXML reads", async () => {
    expect(await printed("print(Constants.InventoryConstants.NumBagSlots, Constants.InventoryConstants.NumReagentBagSlots, NUM_BAG_SLOTS)")).toEqual(["4 1 4"]);
  });

  it("pick the female form of a string for a female gender", async () => {
    expect(await printed("READY, READY_FEMALE = 'Ready', 'Ready (f)'", "print(GetText('READY', 3), GetText('READY', 2), GetText('READY'), GetText('ACCEPT', 3))")).toEqual(["Ready (f) Ready Ready Accept"]);
  });

  it("keep a global string that is already defined", async () => {
    const session = await startPreview({ lua, files: memoryFiles({ ...fakes, "MyAddon/MyAddon.toc": TOC, "MyAddon/Core.lua": "print(ACCEPT, CANCEL)" }), measurer: fakeTextMeasurer, addon: "MyAddon", story: null, globalStrings: { ACCEPT: "Take" } });
    expect(session.printed).toEqual(["Take Cancel"]);
  });

  it("take a static constants table and leave it as it is", async () => {
    expect(await printed("local constants = { A = 1 }", "print(select('#', RegisterStaticConstants(constants)), constants.A)")).toEqual(["0 1"]);
  });

  it("report a client that is not a GM client", async () => {
    expect(await printed("print(IsGMClient())")).toEqual(["false"]);
  });
});

describe("Fonts", () => {
  it("defines the common font objects", async () => {
    expect(
      await printed(
        "for _, name in ipairs({ 'GameFontNormal', 'GameFontNormalSmall', 'GameFontNormalLarge', 'GameFontNormalHuge', 'GameFontHighlight', 'GameFontHighlightSmall', 'GameFontHighlightLarge', 'GameFontDisable', 'GameFontDisableSmall', 'GameFontWhite', 'GameFontRed', 'GameFontGreen', 'GameTooltipText', 'GameTooltipHeaderText', 'ChatFontNormal', 'NumberFontNormal', 'SystemFont_Small', 'SystemFont_Med1', 'SystemFont_Large' }) do",
        "  local font = _G[name]",
        "  assert(font and font:GetObjectType() == 'Font' and font:GetName() == name, name)",
        "end",
        "print(GameFontNormal:GetFont())",
        "print(GameFontNormal:GetTextColor())",
        "print(GameFontHighlightSmall:GetFont())",
        "print(GameFontHighlightSmall:GetTextColor())",
        "print(GameFontDisable:GetTextColor())",
        "print(GameFontNormal:GetShadowOffset())",
        "print(GameFontNormalHuge:GetFont())",
        "print(NumberFontNormal:GetFont())",
        "print(GameTooltipHeaderText:GetFont())",
        "print(GameTooltipText:GetJustifyH())",
        "print(SystemFont_Med1:GetFont())",
        "local fs = UIParent:CreateFontString()",
        "fs:SetFontObject(GameFontRed)",
        "fs:SetText('x')",
        "print(fs:GetFont())",
        "print(fs:GetTextColor())",
        "local b = CreateFrame('Button')",
        "b:SetNormalFontObject('GameFontNormal')",
        "b:SetHighlightFontObject('GameFontHighlight')",
        "b:SetDisabledFontObject('GameFontDisable')",
        "b:SetText('ok')",
        "b:Disable()",
        "print(b:GetFontString():GetTextColor())",
      ),
    ).toEqual([
      "Fonts\\FRIZQT__.TTF 12 ",
      "1 0.82 0 1",
      "Fonts\\FRIZQT__.TTF 10 ",
      "1 1 1 1",
      "0.5 0.5 0.5 1",
      "1 -1",
      "Fonts\\FRIZQT__.TTF 20 ",
      "Fonts\\ARIALN.TTF 14 OUTLINE",
      "Fonts\\FRIZQT__.TTF 14 ",
      "LEFT",
      "Fonts\\FRIZQT__.TTF 12 ",
      "Fonts\\FRIZQT__.TTF 12 ",
      "1 0.1 0.1 1",
      "0.5 0.5 0.5 1",
    ]);
  });
});

describe("GameTooltip frames", () => {
  it("are tooltip frames created by CreateFrame", async () => {
    expect(
      await printed(
        "print(GameTooltip:GetObjectType(), ItemRefTooltip:GetObjectType(), GameTooltip:GetParent() == UIParent, GameTooltip:IsShown())",
        "GameTooltip:AddLine('x')",
        "print(GameTooltipTextLeft1:GetFontObject() == GameTooltipHeaderText)",
        "GameTooltip:AddLine('y')",
        "print(GameTooltipTextLeft2:GetFontObject() == GameTooltipText)",
      ),
    ).toEqual(["GameTooltip GameTooltip true false", "true", "true"]);
  });

  it("forgets its data when the lines are cleared", async () => {
    expect(
      await printed(
        "GameTooltip:SetItemByID(6948)",
        "print(GameTooltip:GetTooltipData().id, types(GameTooltip:GetItem()))",
        "GameTooltip:SetText('plain')",
        "print(GameTooltip:GetTooltipData(), GameTooltip:GetItem())",
        "GameTooltip:SetUnit('player')",
        "GameTooltip:Hide()",
        "print(GameTooltip:GetUnit())",
      ),
    ).toEqual(["6948 string string number", "nil nil", "nil"]);
  });
});

describe("frames of the fakes", () => {
  it("all have a rectangle, or are hidden until the game shows them", async () => {
    const session = await preview(fakes, []);
    const { nodes } = session.result().snapshot;
    const unresolved = nodes.filter((node) => node.visible && node.rect === null);
    expect(unresolved).toEqual([]);
  });

  it("put the chat, error and minimap frames where the game does by default", async () => {
    const session = await preview(fakes, []);
    const { nodes, screen } = session.result().snapshot;
    expect(named(nodes, "ChatFrame1")?.rect).toEqual({ left: 32, bottom: 95, width: 430, height: 120 });
    expect(named(nodes, "UIErrorsFrame")?.rect).toEqual({ left: (screen.width - 512) / 2, bottom: screen.height - 122 - 60, width: 512, height: 60 });
    expect(named(nodes, "Minimap")?.rect).toMatchObject({ width: 140, height: 140 });
  });

  it("hide the addon compartment until an addon registers", async () => {
    const session = await preview(fakes, ["print(AddonCompartmentFrame:IsShown(), AddonCompartmentFrame:GetWidth())", "AddonCompartmentFrame:RegisterAddon({ text = 'MyAddon' })", "print(AddonCompartmentFrame:IsShown(), AddonCompartmentFrame:GetLeft() == Minimap:GetLeft() + 6)"]);
    expect(session.printed).toEqual(["false 24", "true true"]);
    expect(session.result().errors).toEqual([]);
  });
});

describe("GameTooltip", () => {
  it("tracks its owner and lines and clears them on Hide", async () => {
    const session = await preview(fakes, [
      "local owner = CreateFrame('Frame', 'MyOwner', UIParent)",
      "owner:SetSize(40, 40)",
      "owner:SetPoint('CENTER')",
      "GameTooltip:HookScript('OnTooltipCleared', function(self) print('cleared', self == GameTooltip) end)",
      "GameTooltip:HookScript('OnShow', function() print('shown') end)",
      "print(GameTooltip:IsShown(), GameTooltip:IsForbidden(), GameTooltip:HasScript('OnTooltipCleared'), GameTooltip:HasScript('OnTooltipSetItem'))",
      "GameTooltip:SetOwner(owner, 'ANCHOR_RIGHT')",
      "GameTooltip:SetText('Title', 1, 1, 1)",
      "GameTooltip:AddLine('Body')",
      "GameTooltip:AddDoubleLine('Left', 'Right', 1, 1, 1, 0, 1, 0)",
      "GameTooltip:Show()",
      "print(GameTooltip:IsOwned(owner), GameTooltip:GetOwner() == owner, GameTooltip:NumLines(), GameTooltipTextLeft1:GetText(), GameTooltipTextRight3:GetText())",
      "print(GameTooltip:GetLeft() == owner:GetRight(), GameTooltip:GetBottom() == owner:GetTop(), GameTooltip:GetWidth() > 20, GameTooltip:GetHeight() > 20)",
    ]);
    expect(session.result().errors).toEqual([]);
    expect(session.printed).toEqual(["false false true false", "cleared true", "cleared true", "shown", "true true 3 Title Right", "true true true true"]);
    expect(named(session.result().snapshot.nodes, "GameTooltip")?.visible).toBe(true);
  });

  it("clears on Hide", async () => {
    expect(
      await printed(
        "GameTooltip:SetOwner(UIParent, 'ANCHOR_NONE')",
        "GameTooltip:SetPoint('CENTER')",
        "GameTooltip:AddLine('Line')",
        "GameTooltip:Show()",
        "GameTooltip:Hide()",
        "print(GameTooltip:IsShown(), GameTooltip:GetOwner(), GameTooltip:NumLines())",
      ),
    ).toEqual(["false nil 0"]);
  });

  it("fills from item, spell and unit data and runs tooltip post calls", async () => {
    expect(
      await printed(
        "TooltipDataProcessor.AddTooltipPostCall(Enum.TooltipDataType.Item, function(tooltip, data) print('item', tooltip == GameTooltip, data.id, data.type, #data.lines) end)",
        "TooltipDataProcessor.AddTooltipPostCall(Enum.TooltipDataType.Unit, function(tooltip, data) print('unit', types(tooltip:GetUnit()), data.guid == UnitGUID('player')) end)",
        "TooltipDataProcessor.AddTooltipPostCall(TooltipDataProcessor.AllTypes, function(tooltip, data) print('any', data.type) end)",
        "GameTooltip:SetOwner(UIParent, 'ANCHOR_CURSOR')",
        "GameTooltip:SetItemByID(6948)",
        "print(types(GameTooltip:GetItem()), GameTooltip:IsShown(), GameTooltipTextLeft1:GetText(), GameTooltip:GetTooltipData().id)",
        "GameTooltip:SetHyperlink('spell:133')",
        "print(GameTooltip:GetSpell())",
        "GameTooltip:SetUnit('player')",
        "print(GameTooltip:GetUnit())",
        "GameTooltip:SetUnit('target')",
        "print(GameTooltip:NumLines(), GameTooltip:GetUnit())",
      ),
    ).toEqual([
      "item true 6948 0 2",
      "any 0",
      "string string number true Hearthstone 6948",
      "any 1",
      "Fireball 133",
      "unit string string string true",
      "any 2",
      "Player player Player-1-00000001",
      "0 nil",
    ]);
  });

  it("offers the shared tooltip helpers", async () => {
    expect(
      await printed(
        "GameTooltip:SetOwner(UIParent, 'ANCHOR_NONE')",
        "GameTooltip_SetTitle(GameTooltip, 'Title')",
        "GameTooltip_AddNormalLine(GameTooltip, 'Normal')",
        "GameTooltip_AddErrorLine(GameTooltip, 'Error')",
        "print(GameTooltip:NumLines(), GameTooltipTextLeft3:GetText())",
        "GameTooltip_Hide()",
        "print(GameTooltip:IsShown())",
      ),
    ).toEqual(["3 Error", "false"]);
  });
});

describe("C_Item", () => {
  it("returns item info in the client's order", async () => {
    expect(
      await printed(
        "print(types(C_Item.GetItemInfoInstant(11122)))",
        "print(C_Item.GetItemInfoInstant('item:11122'))",
        "print(types(C_Item.GetItemInfo(6948)))",
        "print((C_Item.GetItemInfo('Hearthstone')), (select(2, C_Item.GetItemInfo(6948))) == C_Item.GetItemLink(6948), (C_Item.GetItemInfoInstant(C_Item.GetItemLink(6948))))",
        "print(C_Item.GetItemInfo('No Such Item'), C_Item.GetItemInfoInstant('No Such Item'), (C_Item.GetItemInfo(424242)))",
      ),
    ).toEqual([
      "number string string string number number number",
      "11122 Armor Miscellaneous INVTYPE_TRINKET 134010 4 0",
      "string string number number number string string number string number number number number number number nil boolean string",
      "Hearthstone true 6948",
      "nil nil Item 424242",
    ]);
  });

  it("answers the single-value and state queries", async () => {
    expect(
      await printed(
        "print(C_Item.GetItemNameByID(6948), C_Item.GetItemIconByID(6948), C_Item.GetItemQualityByID(11122), C_Item.GetItemInventoryTypeByID(11122), C_Item.GetItemIDForItemInfo('Linen Cloth'))",
        "print(types(C_Item.GetDetailedItemLevelInfo(19019)), types(C_Item.GetItemQualityColor(4)), select(4, C_Item.GetItemQualityColor(4)))",
        "print(C_Item.IsEquippableItem(11122), C_Item.IsEquippableItem(6948), C_Item.IsEquippedItem(11122), C_Item.GetItemCount(6948), C_Item.DoesItemExistByID(6948), C_Item.IsItemDataCachedByID(6948))",
        "print(types(C_Item.GetItemCooldown(6948)), types(C_Item.IsUsableItem(6948)), C_Item.GetItemSpell(6948), type(C_Item.GetItemStats(C_Item.GetItemLink(19019))))",
        "print(C_Item.GetItemClassInfo(4), C_Item.GetItemSubClassInfo(2, 7))",
      ),
    ).toEqual([
      "Hearthstone 134414 2 12 2589",
      "number boolean number number number number string ffa335ee",
      "true false false 0 true true",
      "number number boolean boolean boolean nil table",
      "Armor One-Handed Swords false",
    ]);
  });

  it("answers load requests with a load result event on the next frame", async () => {
    const session = await preview(fakes, [
      "local frame = CreateFrame('Frame')",
      "frame:RegisterEvent('ITEM_DATA_LOAD_RESULT')",
      "frame:RegisterEvent('SPELL_DATA_LOAD_RESULT')",
      "frame:SetScript('OnEvent', function(self, event, id, success) print(event, id, success) end)",
      "C_Item.RequestLoadItemDataByID(6948)",
      "C_Spell.RequestLoadSpellData(133)",
      "print('requested')",
    ]);
    expect(session.printed).toEqual(["requested", "ITEM_DATA_LOAD_RESULT 6948 true", "SPELL_DATA_LOAD_RESULT 133 true"]);
    expect(session.result().errors).toEqual([]);
  });
});

describe("Instance", () => {
  it("reports the open world", async () => {
    expect(
      await printed(
        "print(IsInInstance())",
        "print(count(GetInstanceInfo()), types(GetInstanceInfo()))",
        "print(GetRealZoneText(), GetZoneText(), GetSubZoneText(), GetMinimapZoneText())",
        "print(count(GetDifficultyInfo(1)), GetDifficultyInfo(9999))",
      ),
    ).toEqual([
      "false none",
      "11 string string number string number number boolean number number nil boolean",
      "Stormwind City Stormwind City Trade District Trade District",
      "11 nil",
    ]);
  });
});

describe("Bindings", () => {
  it("remembers bindings and clears one owner's overrides", async () => {
    expect(
      await printed(
        "local owner, other = CreateFrame('Frame'), CreateFrame('Frame')",
        "print(GetBindingKey('MYADDON_TOGGLE'), GetBindingAction('F5') == '', GetBindingText('CTRL-F5'), GetCurrentBindingSet())",
        "print(SetBinding('F5', 'MYADDON_TOGGLE'), SetBinding('CTRL-F5', 'MYADDON_TOGGLE'), SetBindingClick('F6', 'MyButton'))",
        "print(GetBindingKey('MYADDON_TOGGLE'))",
        "print(GetBindingAction('F5'), GetBindingAction('F6'))",
        "SetOverrideBinding(owner, false, 'F5', 'MYADDON_OTHER')",
        "SetOverrideBindingClick(other, true, 'F7', 'MyButton', 'RightButton')",
        "print(GetBindingAction('F5'), GetBindingAction('F5', true), GetBindingAction('F7', true))",
        "ClearOverrideBindings(owner)",
        "print(GetBindingAction('F5', true), GetBindingAction('F7', true))",
        "SetBinding('F5')",
        "print(GetBindingKey('MYADDON_TOGGLE'))",
      ),
    ).toEqual([
      "nil true CTRL-F5 1",
      "true true true",
      "CTRL-F5 F5",
      "MYADDON_TOGGLE CLICK MyButton:LeftButton",
      "MYADDON_TOGGLE MYADDON_OTHER CLICK MyButton:RightButton",
      "MYADDON_TOGGLE CLICK MyButton:RightButton",
      "CTRL-F5",
    ]);
  });
});

describe("ItemRef", () => {
  it("lets SetItemRef be hooked and announces the link", async () => {
    expect(
      await printed(
        "hooksecurefunc('SetItemRef', function(link, text, button) print('hook', link, button) end)",
        "EventRegistry:RegisterCallback('SetItemRef', function(owner, link) print('registry', owner, link) end, 'me')",
        "SetItemRef('item:6948', '[Hearthstone]', 'LeftButton')",
        "print(ItemRefTooltip:IsShown(), ItemRefTooltipTextLeft1:GetText(), GameTooltip:NumLines(), HandleModifiedItemClick(C_Item.GetItemLink(6948)))",
        "SetItemRef('player:Someone', '[Someone]', 'LeftButton')",
      ),
    ).toEqual(["registry me item:6948", "hook item:6948 LeftButton", "true Hearthstone 0 false", "registry me player:Someone", "hook player:Someone LeftButton"]);
  });
});

describe("Unit", () => {
  it("describes the player", async () => {
    expect(
      await printed(
        "print(UnitName('player'))",
        "print(UnitFullName('player'))",
        "print(UnitClass('player'))",
        "print(UnitClassBase('player'))",
        "print(UnitRace('player'))",
        "print(UnitFactionGroup('player'))",
        "print(UnitGUID('player'), UnitLevel('player'), UnitSex('player'), GetUnitName('player', true), UnitTokenFromGUID(UnitGUID('player')))",
        "print(UnitExists('player'), UnitIsPlayer('player'), UnitIsUnit('player', 'player'), UnitAffectingCombat('player'), UnitIsDeadOrGhost('player'), UnitCanAttack('player', 'player'), UnitIsFriend('player', 'player'))",
        "print(types(UnitHealth('player'), UnitHealthMax('player'), UnitPower('player'), UnitPowerMax('player'), UnitXP('player'), UnitXPMax('player')), UnitPowerType('player'))",
        "print(types(UnitPosition('player')), UnitGroupRolesAssigned('player'), UnitClassification('player'), UnitReaction('player', 'player'), UnitCreatureType('player'))",
        "print(UnitCastingInfo('player'), UnitChannelInfo('player'), UnitInRaid('player'), UnitInParty('player'), UnitIsGroupLeader('player'))",
      ),
    ).toEqual([
      "Player nil",
      "Player Forever",
      "Mage MAGE 8",
      "MAGE 8",
      "Human Human 1",
      "Alliance Alliance",
      "Player-1-00000001 80 2 Player player",
      "true true true false false false true",
      "number number number number number number 0 MANA",
      "number number number number NONE normal 5 Humanoid 7",
      "nil nil nil false false",
    ]);
  });

  it("treats every other unit as absent", async () => {
    expect(
      await printed(
        "print(UnitExists('target'), UnitName('target'), UnitGUID('target'), UnitClass('target'), UnitLevel('target'), UnitHealth('target'))",
        "print(UnitIsUnit('target', 'target'), UnitIsPlayer('target'), UnitIsDead('pet'), UnitIsFriend('player', 'target'), UnitReaction('player', 'target'))",
      ),
    ).toEqual(["false nil nil nil 0 0", "false false false false nil"]);
  });
});

describe("Player, Group and Input", () => {
  it("describes the character and realm", async () => {
    expect(
      await printed(
        "print(GetRealmName(), GetNormalizedRealmName(), GetCurrentRegion(), GetCurrentRegionName(), IsLoggedIn(), GetMoney(), GetMaxPlayerLevel())",
        "print(GetPlayerInfoByGUID(UnitGUID('player')))",
        "print(GetPlayerInfoByGUID('Player-1-0000FFFF'), Ambiguate('Player-Forever', 'none'), Ambiguate('Other-Elsewhere', 'none'))",
        "print(types(GetUnitSpeed('player')), types(GetServerTime(), GetPlayerFacing()), types(GetGameTime()))",
        "print(IsMounted(), IsFlying(), IsSwimming(), IsResting(), IsIndoors(), IsStealthed(), IsPlayerMoving(), GetProfessions(), GetXPExhaustion())",
      ),
    ).toEqual([
      "Forever Forever 1 US true 1234567 80",
      "Mage MAGE Human Human 2 Player ",
      "nil Player Other-Elsewhere",
      "number number number number number number number number",
      "false false false true false false false nil nil",
    ]);
  });

  it("reports no group and no guild", async () => {
    expect(
      await printed(
        "print(IsInGroup(), IsInGroup(LE_PARTY_CATEGORY_INSTANCE), IsInRaid(), IsInGuild(), GetNumGroupMembers(), GetNumSubgroupMembers())",
        "print(GetRaidRosterInfo(1), GetGuildInfo('player'), GetRaidTargetIndex('player'), types(GetNumGuildMembers()))",
        "C_PartyInfo.InviteUnit('Someone')",
        "C_GuildInfo.GuildRoster()",
      ),
    ).toEqual(["false false false false 0 0", "nil nil nil number number number"]);
  });

  it("reports idle keys, mouse and cursor", async () => {
    expect(
      await printed(
        "print(IsShiftKeyDown(), IsControlKeyDown(), IsAltKeyDown(), IsModifierKeyDown(), IsMouseButtonDown('LeftButton'), IsModifiedClick('CHATLINK'), IsKeyDown('A'))",
        "print(types(GetCursorPosition()), types(GetMouseFoci()), #GetMouseFoci(), GetCursorInfo(), CursorHasItem(), SetCursor('BUY_CURSOR'), GetCurrentKeyBoardFocus())",
        "ClearCursor()",
        "ResetCursor()",
      ),
    ).toEqual(["false false false false false false false", "number number table 0 nil false true nil"]);
  });
});

describe("C_Spell and C_SpellBook", () => {
  it("returns spell data in the client's shapes", async () => {
    expect(
      await printed(
        "local info = C_Spell.GetSpellInfo(133)",
        "print(info.name, info.iconID, info.originalIconID, info.castTime, info.minRange, info.maxRange, info.spellID)",
        "print(C_Spell.GetSpellName(133), C_Spell.GetSpellName('Fireball'), C_Spell.GetSpellInfo('No Such Spell'), C_Spell.GetSpellName(424242))",
        "print(types(C_Spell.GetSpellTexture(133)), types(C_Spell.IsSpellUsable(133)), types(C_Spell.GetSpellLink(133), C_Spell.GetSpellSubtext(133), C_Spell.GetSpellDescription(133)))",
        "local cooldown = C_Spell.GetSpellCooldown(133)",
        "print(cooldown.startTime, cooldown.duration, cooldown.isEnabled, cooldown.modRate, C_Spell.GetSpellCharges(133), C_Spell.GetSpellCastCount(133))",
        "print(C_Spell.DoesSpellExist(133), C_Spell.IsSpellDataCached(133), C_Spell.IsSpellPassive(133), C_Spell.IsSpellInRange(133, 'target'), C_Spell.GetOverrideSpell(133))",
      ),
    ).toEqual([
      "Fireball 135812 135812 2250 0 40 133",
      "Fireball Fireball nil Spell 424242",
      "number number boolean boolean string string string",
      "0 0 true 1 nil 0",
      "true true false nil 133",
    ]);
  });

  it("describes an empty spell book", async () => {
    expect(
      await printed(
        "local line = C_SpellBook.GetSpellBookSkillLineInfo(1)",
        "print(C_SpellBook.GetNumSpellBookSkillLines(), line.name, line.itemIndexOffset, line.numSpellBookItems, C_SpellBook.GetSpellBookSkillLineInfo(2))",
        "print(C_SpellBook.IsSpellKnown(133), C_SpellBook.IsSpellInSpellBook(133, Enum.SpellBookSpellBank.Player), IsPlayerSpell(133), C_SpellBook.FindSpellOverrideByID(133))",
        "print(C_SpellBook.GetSpellBookItemInfo(1, Enum.SpellBookSpellBank.Player), C_SpellBook.HasPetSpells())",
      ),
    ).toEqual(["1 General 0 0 nil", "false false false 133", "nil nil"]);
  });
});

describe("maps, bags, currency and tooltip data", () => {
  it("places the player on a small map tree", async () => {
    expect(
      await printed(
        "local map = C_Map.GetMapInfo(C_Map.GetBestMapForUnit('player'))",
        "print(map.mapID, map.name, map.mapType == Enum.UIMapType.Zone, map.parentMapID, map.flags, C_Map.GetMapInfo(999999), C_Map.GetBestMapForUnit('target'))",
        "print(C_Map.GetPlayerMapPosition(84, 'player'):GetXY())",
        "print(#C_Map.GetMapChildrenInfo(947), C_Map.GetMapChildrenInfo(947)[1].name, #C_Map.GetMapChildrenInfo(84), types(C_Map.GetMapRectOnMap(84, 13)))",
        "print(types(C_Map.GetWorldPosFromMapPos(84, CreateVector2D(0.25, 0.75))), C_Map.GetAreaInfo(1519), C_Map.GetAreaInfo(1), C_Map.GetMapGroupID(84))",
        "local point = { uiMapID = 84, position = CreateVector2D(0.1, 0.2) }",
        "print(C_Map.CanSetUserWaypointOnMap(84), C_Map.HasUserWaypoint())",
        "C_Map.SetUserWaypoint(point)",
        "print(C_Map.HasUserWaypoint(), C_Map.GetUserWaypoint() == point)",
        "C_Map.ClearUserWaypoint()",
        "print(C_Map.HasUserWaypoint(), C_Map.GetUserWaypoint())",
      ),
    ).toEqual([
      "84 Stormwind City true 37 0 nil nil",
      "0.5 0.5",
      "1 Eastern Kingdoms 0 number number number number",
      "number table Stormwind City nil nil",
      "true false",
      "true true",
      "false nil",
    ]);
  });

  it("reports an empty backpack", async () => {
    expect(
      await printed(
        "print(C_Container.GetContainerNumSlots(BACKPACK_CONTAINER), C_Container.GetContainerNumSlots(1), NUM_BAG_SLOTS, NUM_TOTAL_EQUIPPED_BAG_SLOTS)",
        "print(types(C_Container.GetContainerNumFreeSlots(0)), C_Container.GetContainerItemInfo(0, 1), C_Container.GetContainerItemID(0, 1), C_Container.GetContainerItemLink(0, 1))",
        "print(C_Container.GetContainerItemQuestInfo(0, 1).isQuestItem, types(C_Container.GetItemCooldown(6948)), C_Container.ContainerIDToInventoryID(1))",
        "C_Container.PickupContainerItem(0, 1)",
        "C_Container.UseContainerItem(0, 1)",
      ),
    ).toEqual(["16 0 4 5", "number number nil nil nil", "false number number number 31"]);
  });

  it("formats money and knows no currency", async () => {
    expect(
      await printed(
        "print(C_CurrencyInfo.GetCoinText(1234567))",
        "print(C_CurrencyInfo.GetCoinText(50000, ' '), C_CurrencyInfo.GetCoinText(0))",
        "print(C_CurrencyInfo.GetCoinTextureString(10203) == GetMoneyString(10203), (C_CurrencyInfo.GetCoinTextureString(10203):gsub('|T.-|t', '*')))",
        "print(C_CurrencyInfo.GetCurrencyInfo(1), C_CurrencyInfo.GetCurrencyListSize(), C_CurrencyInfo.GetCurrencyIDFromLink('|Hcurrency:1191:0|h[Valor]|h'))",
      ),
    ).toEqual(["123 Gold, 45 Silver, 67 Copper", "5 Gold 0 Copper", "true 1* 2* 3*", "nil 0 1191"]);
  });

  it("builds tooltip data with typed, coloured lines", async () => {
    expect(
      await printed(
        "local data = C_TooltipInfo.GetItemByID(11122)",
        "print(data.type == Enum.TooltipDataType.Item, data.id, type(data.dataInstanceID), #data.lines, data.lines[1].leftText, data.lines[1].type == Enum.TooltipDataLineType.ItemName, types(data.lines[1].leftColor:GetRGB()))",
        "print(C_TooltipInfo.GetHyperlink(C_Item.GetItemLink(6948)).lines[1].leftText, C_TooltipInfo.GetSpellByID(116).lines[1].leftText, C_TooltipInfo.GetHyperlink('quest:1'))",
        "local unit = C_TooltipInfo.GetUnit('player')",
        "print(unit.type, unit.guid, unit.lines[1].leftText, unit.lines[2].leftText, C_TooltipInfo.GetUnit('target'), C_TooltipInfo.GetBagItem(0, 1), C_TooltipInfo.GetInventoryItem('player', 1))",
      ),
    ).toEqual([
      "true 11122 number 2 Carrot on a Stick true number number number",
      "Hearthstone Frostbolt nil",
      "2 Player-1-00000001 Player Level 80 Human Mage nil nil nil",
    ]);
  });
});

describe("Color, Util, Enum and Constants", () => {
  it("builds colour objects and the colour tables", async () => {
    expect(
      await printed(
        "local color = CreateColor(1, 0.5, 0, 1)",
        "print(color.r, color.g, color.b, color.a, color:GetRGB())",
        "print(color:GenerateHexColor(), color:WrapTextInColorCode('text'), color:GenerateHexColorMarkup(), color:IsEqualTo(CreateColorFromBytes(255, 127.5, 0, 255)))",
        "print(RAID_CLASS_COLORS.MAGE.colorStr, RAID_CLASS_COLORS.MAGE:WrapTextInColorCode('Mage'), C_ClassColor.GetClassColor('MAGE') == RAID_CLASS_COLORS.MAGE, types(GetClassColor('MAGE')))",
        "print(ITEM_QUALITY_COLORS[4].hex, types(ITEM_QUALITY_COLORS[4].r, ITEM_QUALITY_COLORS[4].color), NORMAL_FONT_COLOR:GetRGB())",
        "print(NORMAL_FONT_COLOR_CODE .. 'x' .. FONT_COLOR_CODE_CLOSE, WrapTextInColorCode('x', 'ff00ff00'), CreateColorFromHexString('ff336699'):GenerateHexColor())",
      ),
    ).toEqual([
      "1 0.5 0 1 1 0.5 0",
      "ffff8000 |cffff8000text|r |cffff8000 true",
      "ff3fc7eb |cff3fc7ebMage|r true number number number string",
      "|cffa335ee number table 1 0.82 0",
      "|cffffd200x|r |cff00ff00x|r ff336699",
    ]);
  });

  it("gives quality colours as colour objects and wraps text in colour codes", async () => {
    expect(
      await printed(
        "local epic = C_ColorOverrides.GetColorForQuality(Enum.ItemQuality.Epic)",
        "print(epic:GenerateHexColorMarkup(), C_ColorOverrides.GetDefaultColorForQuality(0):GenerateHexColor(), C_ColorOverrides.GetColorForQuality(4) ~= epic)",
        "print(C_ColorUtil.GenerateTextColorCode(CreateColor(1, 0.5, 0, 0.2)), C_ColorUtil.WrapTextInColor('x', epic), C_ColorUtil.WrapTextInColorCode('y', 'ff00ff00'))",
      ),
    ).toEqual(["|cffa335ee ff9d9d9d true", "ffff8000 |cffa335eex|r |cff00ff00y|r"]);
  });

  it("builds quality colours with CreateColor alone, as the client's colour manager does before the colour helpers load", async () => {
    expect(await printed("CreateColorFromHexString, CreateColorFromBytes = nil, nil", "print(C_ColorOverrides.GetColorForQuality(2):GenerateHexColor())")).toEqual(["ff1eff00"]);
  });

  it("builds curves that evaluate between their points", async () => {
    expect(
      await printed(
        "local curve = C_CurveUtil.CreateCurve()",
        "print(curve:GetType(), curve:GetPointCount(), curve:Evaluate(0.5))",
        "curve:AddPoint(1, 100)",
        "curve:AddPoint(0, 0)",
        "print(curve:GetPointCount(), curve:GetPoint(1):GetXY())",
        "print(curve:Evaluate(-1), curve:Evaluate(0.25), curve:Evaluate(2))",
        "curve:SetType(Enum.LuaCurveType.Step)",
        "print(curve:GetType(), curve:Evaluate(0.75), curve:Copy():Evaluate(0.75), #curve:GetPoints())",
        "curve:RemovePoint(1)",
        "print(curve:GetPointCount(), curve:Evaluate(0))",
        "curve:ClearPoints()",
        "print(curve:GetPointCount(), curve:HasSecretValues())",
      ),
    ).toEqual(["0 0 0", "2 0 0", "0 25 100", "1 0 0 2", "1 100", "0 false"]);
  });

  it("offers the shared table, mixin and number helpers", async () => {
    expect(
      await printed(
        "local mixin = { Init = function(self, value) self.value = value end, Get = function(self) return self.value end }",
        "local object = CreateAndInitFromMixin(mixin, 5)",
        "print(object:Get(), Mixin({}, mixin, { extra = 1 }).extra, CreateFromMixins(mixin).Get == mixin.Get)",
        "local source = { nested = { 1, 2 } }",
        "print(CopyTable(source).nested ~= source.nested, CopyTable(source, true).nested == source.nested, tContains({ 'a', 'b' }, 'b'), tIndexOf({ 'a', 'b' }, 'b'), tInvert({ 'a' }).a, #GetKeysArray({ a = 1, b = 2 }))",
        "print(Clamp(5, 0, 1), Saturate(-1), Lerp(0, 10, 0.5), Round(2.5), Round(-2.5), GenerateClosure(function(a, b, c) return a + b + c end, 1, 2)(3), count(nop()))",
        "print(BreakUpLargeNumbers(1234567), BreakUpLargeNumbers(123), BreakUpLargeNumbers(12.5), AbbreviateNumbers(1500), AbbreviateLargeNumbers(2500000), FormatLargeNumber(1000))",
        "print(SecondsToTime(3725), '[' .. SecondsToTime(59, true) .. ']', CreateAtlasMarkup('checkmark', 16, 16), CreateVector2D(1, 2):GetXY())",
        "print(CreateSimpleTextureMarkup('Interface/Icons/Temp', 16), CreateTextureMarkup('Interface/Icons/Temp', 64, 64, 16, 16, 0, 0.5, 0, 0.5))",
      ),
    ).toEqual([
      "5 1 true",
      "true true true 2 1 2",
      "1 0 5 3 -3 6 0",
      "1,234,567 123 12.50 1.5K 2.5M 1,000",
      "1 Hr 2 Min 5 Sec [] |A:checkmark:16:16:0:0|a 1 2",
      "|TInterface/Icons/Temp:16:16:0:0|t |TInterface/Icons/Temp:16:16:0:0:64:64:0:32:0:32|t",
    ]);
  });

  it("defines the enumerations and constants of the Forever client", async () => {
    expect(
      await printed(
        "print(Enum.TooltipDataType.Unit, Enum.ItemQuality.Epic, Enum.BagIndex.Backpack, Enum.UIMapType.Zone, Enum.PowerType.Mana, Enum.SpellBookSpellBank.Player, Enum.ItemClass.Armor, Enum.ItemBind.OnEquip)",
        "print(WOW_PROJECT_ID == WOW_PROJECT_CAMELOT, WOW_PROJECT_ID ~= WOW_PROJECT_MAINLINE, WOW_PROJECT_CAMELOT, STANDARD_TEXT_FONT, INVSLOT_TRINKET1, INVSLOT_LAST_EQUIPPED)",
        "print(ACCEPT, CANCEL, OKAY, YES, NO, CLOSE, UNKNOWN, LOCALIZED_CLASS_NAMES_MALE.MAGE, #CLASS_ICON_TCOORDS.MAGE, LE_PARTY_CATEGORY_HOME)",
      ),
    ).toEqual(["2 4 0 3 0 0 4 2", "true true 18 Fonts\\FRIZQT__.TTF 13 19", "Accept Cancel Okay Yes No Close Unknown Mage 4 1"]);
  });
});

describe("remaining groups", () => {
  it("never reports a secret value", async () => {
    expect(
      await printed(
        "print(issecretvalue('x'), issecrettable({}), hasanysecretvalues(1, 2), canaccessvalue('x'), canaccesstable({}), canaccessallvalues(1, 2), scrubsecretvalues(1, 'a'))",
        "print(C_Secrets.ShouldAurasBeSecret(), C_Secrets.ShouldSpellAuraBeSecret(133), C_Secrets.ShouldUnitIdentityBeSecret('player'), C_Secrets.HasSecretRestrictions(), C_Secrets.GetSpellAuraSecrecy(133) == Enum.SecrecyLevel.NeverSecret, C_RestrictedActions.IsAddOnRestrictionActive(Enum.AddOnRestrictionType.Combat))",
      ),
    ).toEqual(["false false false true true true 1 a", "false false false false true false"]);
  });

  it("describes the client", async () => {
    expect(
      await printed(
        "print(GetScreenWidth() == UIParent:GetWidth(), GetScreenHeight() == UIParent:GetHeight(), types(GetPhysicalScreenSize()), GetFramerate(), types(GetNetStats()))",
        "print(GetFileIDFromPath('Interface\\\\Icons\\\\INV_Misc_QuestionMark'), GetAddOnMemoryUsage('MyAddon'), IsMacClient(), IsWindowsClient(), C_EventUtils.IsEventValid('PLAYER_LOGIN'), C_GameRules.IsGameRuleActive(1), C_UIFileAsset.IsKnownFile('Interface\\\\AddOns\\\\MyAddon\\\\icon'))",
        "UpdateAddOnMemoryUsage()",
        "ReloadUI()",
        "C_UI.Reload()",
      ),
    ).toEqual(["true true number number 60 number number number number", "nil 0 false true true false true"]);
  });

  it("accepts chat output and addon messages", async () => {
    expect(
      await printed(
        "print(C_ChatInfo.RegisterAddonMessagePrefix('MyAddon'), C_ChatInfo.RegisterAddonMessagePrefix('MyAddon'), C_ChatInfo.IsAddonMessagePrefixRegistered('MyAddon'), C_ChatInfo.IsAddonMessagePrefixRegistered('Other'))",
        "print(C_ChatInfo.SendAddonMessage('MyAddon', 'hello', 'PARTY') == Enum.SendAddonMessageResult.Success, C_ChatInfo.InChatMessagingLockdown(), ChatEdit_InsertLink('link'), ChatEdit_GetActiveWindow())",
        "DEFAULT_CHAT_FRAME:AddMessage('hello', 1, 1, 1)",
        "UIErrorsFrame:AddMessage('error', 1, 0, 0)",
        "SendChatMessage('hello', 'SAY')",
        "print(DEFAULT_CHAT_FRAME == ChatFrame1, DEFAULT_CHAT_FRAME:GetObjectType())",
      ),
    ).toEqual(["0 1 true false", "true false false nil", "true Frame"]);
  });

  it("plays sounds silently", async () => {
    expect(
      await printed(
        "print(PlaySound(SOUNDKIT.IG_MAINMENU_OPTION_CHECKBOX_ON, 'Master'))",
        "print(PlaySoundFile('Interface\\\\AddOns\\\\MyAddon\\\\ding.ogg', 'SFX'))",
        "StopSound(2)",
      ),
    ).toEqual(["true 1", "true 2"]);
  });

  it("shows a static popup and runs its handlers", async () => {
    const session = await preview(fakes, [
      "StaticPopupDialogs.MYADDON_CONFIRM = {",
      "  text = 'Delete %s?', button1 = YES, button2 = NO,",
      "  OnShow = function(self, data) print('show', data) end,",
      "  OnAccept = function(self, data) print('accept', data) end,",
      "  OnHide = function(self) print('hide', self.which) end,",
      "}",
      "local dialog = StaticPopup_Show('MYADDON_CONFIRM', 'profile', nil, 'payload')",
      "print(dialog:GetName(), dialog:IsShown(), dialog.Text:GetText(), dialog.data, StaticPopup_Visible('MYADDON_CONFIRM'), StaticPopup_Show('MYADDON_UNKNOWN'))",
      "dialog.button1:GetScript('OnClick')(dialog.button1, 'LeftButton')",
      "print(dialog:IsShown(), StaticPopup_Visible('MYADDON_CONFIRM'))",
      "print(StaticPopup_Show('MYADDON_CONFIRM', 'again') == dialog, dialog.Text:GetText(), dialog.data)",
    ]);
    expect(session.result().errors).toEqual([]);
    expect(session.printed).toEqual([
      "show payload",
      "StaticPopup1 true Delete profile? payload StaticPopup1 nil",
      "accept payload",
      "hide MYADDON_CONFIRM",
      "false nil",
      "show nil",
      "true Delete again? nil",
    ]);
    expect(named(session.result().snapshot.nodes, "StaticPopup1")?.visible).toBe(true);
  });

  it("shows and hides panels", async () => {
    expect(
      await printed(
        "local panel = CreateFrame('Frame', 'MyPanel', UIParent)",
        "panel:Hide()",
        "tinsert(UISpecialFrames, 'MyPanel')",
        "ShowUIPanel(panel)",
        "print(panel:IsShown(), #UISpecialFrames)",
        "HideUIPanel(panel)",
        "print(panel:IsShown())",
      ),
    ).toEqual(["true 1", "false"]);
  });

  it("dispatches EventRegistry callbacks to their owners", async () => {
    expect(
      await printed(
        "local owner = {}",
        "print(EventRegistry:RegisterCallback('MyAddon.Changed', function(self, bound, value) print('owned', self == owner, bound, value) end, owner, 'bound') == owner)",
        "local generated = EventRegistry:RegisterCallback('MyAddon.Other', function(self, value) print('generated', type(self), value) end)",
        "local handle = EventRegistry:RegisterCallbackWithHandle('MyAddon.Handle', function(self, value) print('handle', value) end, owner)",
        "EventRegistry:TriggerEvent('MyAddon.Changed', 1)",
        "EventRegistry:TriggerEvent('MyAddon.Other', 2)",
        "EventRegistry:TriggerEvent('MyAddon.Handle', 3)",
        "EventRegistry:UnregisterCallback('MyAddon.Changed', owner)",
        "EventRegistry:UnregisterCallback('MyAddon.Other', generated)",
        "handle:Unregister()",
        "EventRegistry:TriggerEvent('MyAddon.Changed', 4)",
        "EventRegistry:TriggerEvent('MyAddon.Other', 5)",
        "EventRegistry:TriggerEvent('MyAddon.Handle', 6)",
        "EventRegistry:TriggerEvent('MyAddon.Unheard')",
        "EventRegistry:RegisterFrameEventAndCallback('PLAYER_LOGIN', function(self) print('login', self) end, 'me')",
      ),
    ).toEqual(["true", "owned true bound 1", "generated number 2", "handle 3", "login me"]);
  });

  it("continues EventUtil callbacks once", async () => {
    const session = await preview(
      fakes,
      [
        "EventUtil.ContinueOnAddOnLoaded(addonName, function() print('loaded') end)",
        "EventUtil.ContinueOnAddOnLoaded('Other', function() print('never') end)",
        "EventUtil.ContinueOnPlayerLogin(function() print('login') end)",
        "EventUtil.RegisterOnceFrameEventAndCallback('BAG_UPDATE', function(bag) print('bag', bag) end)",
        "C_Timer.After(1, function() EventUtil.ContinueOnAddOnLoaded(addonName, function() print('at once') end) end)",
      ],
      ["Preview.FireEvent('BAG_UPDATE', 2)", "Preview.FireEvent('BAG_UPDATE', 3)", "Preview.Advance(2)"],
    );
    expect(session.result().errors).toEqual([]);
    expect(session.printed).toEqual(["loaded", "login", "bag 2", "at once"]);
  });

  it("pools frames, textures and font strings", async () => {
    expect(
      await printed(
        "local pool = CreateFramePool('Frame', UIParent, nil, nil, false, function(frame) frame.initialized = true end)",
        "local first, firstNew = pool:Acquire()",
        "local second = pool:Acquire()",
        "first:SetPoint('CENTER')",
        "first:Show()",
        "print(firstNew, first.initialized, first:GetParent() == UIParent, pool:GetNumActive(), pool:IsActive(first), pool:Release(first), pool:Release(first))",
        "print(first:IsShown(), first:GetNumPoints(), pool:GetNumActive(), pool:IsActive(first), pool:GetNextActive() == second)",
        "local again, againNew = pool:Acquire()",
        "print(again == first, againNew)",
        "local seen = 0",
        "for frame in pool:EnumerateActive() do seen = seen + 1 end",
        "pool:ReleaseAll()",
        "print(seen, pool:GetNumActive())",
        "local textures, strings = CreateTexturePool(UIParent, 'ARTWORK'), CreateFontStringPool(UIParent, 'OVERLAY')",
        "print(textures:Acquire():GetObjectType(), strings:Acquire():GetObjectType())",
        "local objects = CreateObjectPool(function() return {} end, function(pool, object, new) object.reset = new end)",
        "print(objects:Acquire().reset)",
      ),
    ).toEqual(["true true true 2 true true false", "false 0 1 false true", "true false", "2 0", "Texture FontString", "true"]);
  });

  it("provides the minimap and the addon compartment", async () => {
    expect(
      await printed(
        "print(Minimap:GetObjectType(), Minimap:GetWidth(), Minimap:GetHeight(), types(Minimap:GetCenter()), Minimap:GetZoom(), Minimap:GetZoomLevels())",
        "Minimap:SetZoom(3)",
        "AddonCompartmentFrame:RegisterAddon({ text = 'My Addon', func = function() end })",
        "AddonCompartmentFrame:UpdateDisplay()",
        "print(Minimap:GetZoom(), #AddonCompartmentFrame.registeredAddons, AddonCompartmentFrame.registeredAddons[1].text)",
      ),
    ).toEqual(["Frame 140 140 number number 0 6", "3 1 My Addon"]);
  });

  it("lists classes and the mage specializations", async () => {
    expect(
      await printed(
        "print(GetNumClasses(), GetClassInfo(8))",
        "print(C_CreatureInfo.GetClassInfo(8).classFile, C_CreatureInfo.GetClassInfo(99), GetClassInfo(99))",
        "print(C_SpecializationInfo.GetSpecialization(), C_SpecializationInfo.GetActiveSpecGroup(), C_SpecializationInfo.GetNumSpecializationsForClassID(8), C_SpecializationInfo.GetNumSpecializationsForClassID(1))",
        "print(count(C_SpecializationInfo.GetSpecializationInfo(1)), types(C_SpecializationInfo.GetSpecializationInfo(1)), (select(2, C_SpecializationInfo.GetSpecializationInfo(1))))",
        "print(count(GetSpecializationInfoForClassID(8, 2)), (select(2, GetSpecializationInfoForClassID(8, 2))), GetSpecializationInfoForClassID(1, 1))",
        "print(GetSpecializationInfoByID(64))",
      ),
    ).toEqual([
      "13 Mage MAGE 8",
      "MAGE nil nil",
      "1 1 3 0",
      "10 number string string number string number number nil number boolean Arcane",
      "9 Fire nil",
      "64 Frost Freezes enemies in their tracks and shatters them with Frost magic. 135846 DAMAGER MAGE Mage",
    ]);
  });

  it("extends C_AddOns for the previewed addon", async () => {
    expect(
      await printed(
        "print(C_AddOns.DoesAddOnExist('MyAddon'), C_AddOns.DoesAddOnExist('Other'), C_AddOns.GetAddOnEnableState('MyAddon') == Enum.AddOnEnableState.All, C_AddOns.GetAddOnEnableState('Other'))",
        "print(C_AddOns.LoadAddOn('MyAddon'))",
        "print(C_AddOns.LoadAddOn('Other'))",
        "print(C_AddOns.IsAddOnLoadable('Other'))",
        "print(C_AddOns.IsAddOnLoadOnDemand('MyAddon'), C_AddOns.GetAddOnDependencies('MyAddon'), C_AddOns.GetAddOnMetadata('MyAddon', 'Interface'))",
        "C_AddOns.EnableAddOn('MyAddon')",
        "C_AddOns.DisableAddOn('MyAddon')",
        "C_AddOns.SaveAddOns()",
      ),
    ).toEqual(["true false true 0", "true nil", "false MISSING", "false MISSING", "false nil 16001"]);
  });

  it("reports empty equipment, auras and quest log", async () => {
    expect(
      await printed(
        "print(GetInventorySlotInfo('HeadSlot'))",
        "print(GetInventoryItemID('player', INVSLOT_HEAD), GetInventoryItemLink('player', 1), GetInventoryItemTexture('player', 1), GetInventoryItemDurability(1))",
        "print(C_UnitAuras.GetPlayerAuraBySpellID(1459), C_UnitAuras.GetAuraDataByIndex('player', 1, 'HELPFUL'), C_UnitAuras.GetAuraDataBySpellName('player', 'Arcane Intellect'), #C_UnitAuras.GetUnitAuras('player', 'HELPFUL'))",
        "print(types(C_QuestLog.GetNumQuestLogEntries()), C_QuestLog.IsQuestFlaggedCompleted(1), C_QuestLog.IsOnQuest(1), C_QuestLog.IsComplete(1), C_QuestLog.GetTitleForQuestID(1), C_QuestLog.GetInfo(1), #C_QuestLog.GetQuestObjectives(1))",
      ),
    ).toEqual(["1 Interface\\PaperDoll\\UI-Backpack-EmptySlot", "nil nil nil nil", "nil nil nil 0", "number number false false false nil nil 0"]);
  });
});
