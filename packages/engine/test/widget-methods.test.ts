import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createLuaRuntime, fakeTextMeasurer, startPreview, type WowLuaRuntime } from "../src/index.ts";
import { memoryFiles } from "./fixtures/files.ts";

let lua: WowLuaRuntime;

beforeEach(async () => {
  lua = await createLuaRuntime();
});

afterEach(() => {
  lua.close();
});

function run(lines: readonly string[], story: readonly string[] = []) {
  return startPreview({
    lua,
    files: memoryFiles({
      "MyAddon/MyAddon.toc": "Core.lua",
      "MyAddon/Core.lua": lines.join("\n"),
      "MyAddon/stories/run.story.lua": story.join("\n"),
    }),
    measurer: fakeTextMeasurer,
    addon: "MyAddon",
    story: "run",
  });
}

describe("Texture", () => {
  it("stores the blend mode, desaturation and rotation", async () => {
    const session = await run([
      "local t = UIParent:CreateTexture()",
      "print(t:GetBlendMode(), t:IsDesaturated(), t:GetDesaturation(), t:GetRotation())",
      "t:SetBlendMode('add')",
      "print(t:GetBlendMode(), t:SetDesaturated(true), t:IsDesaturated(), t:GetDesaturation())",
      "t:SetDesaturated(false)",
      "t:SetDesaturation(0.4)",
      "t:SetRotation(1.5)",
      "print(t:IsDesaturated(), t:GetDesaturation(), t:GetRotation())",
      "t:SetDesaturation(7)",
      "print(t:GetDesaturation())",
      "print(pcall(t.SetBlendMode, t, 'SCREEN'))",
      "print(pcall(t.SetRotation, t, 'x'))",
    ]);
    expect(session.printed.slice(0, 4)).toEqual(["BLEND false 0 0", "ADD true true 1", "true 0.4 1.5", "1"]);
    expect(session.printed[4]).toMatch(/^false\s.*SetBlendMode/);
    expect(session.printed[5]).toMatch(/^false\s.*SetRotation/);
    expect(session.result().errors).toEqual([]);
  });

  it("takes mask textures and lets them go again", async () => {
    const session = await run([
      "local t = UIParent:CreateTexture()",
      "local mask = UIParent:CreateMaskTexture()",
      "local other = UIParent:CreateMaskTexture()",
      "t:AddMaskTexture(mask)",
      "t:AddMaskTexture(mask)",
      "t:AddMaskTexture(other)",
      "print(t:GetNumMaskTextures(), t:GetMaskTexture(1) == mask, t:GetMaskTexture(2) == other, t:GetMaskTexture(3))",
      "t:RemoveMaskTexture(mask)",
      "print(t:GetNumMaskTextures(), t:GetMaskTexture(1) == other)",
      "print(pcall(t.AddMaskTexture, t, UIParent:CreateTexture()))",
      "print(pcall(t.RemoveMaskTexture, t, nil))",
    ]);
    expect(session.printed.slice(0, 2)).toEqual(["2 true true nil", "1 true"]);
    expect(session.printed[2]).toMatch(/^false\s.*AddMaskTexture/);
    expect(session.printed[3]).toMatch(/^false\s.*RemoveMaskTexture/);
    expect(session.result().errors).toEqual([]);
  });

  it("applies the XML alphaMode, desaturated and rotation attributes", async () => {
    const session = await startPreview({
      lua,
      files: memoryFiles({
        "MyAddon/MyAddon.toc": "Art.xml",
        "MyAddon/Art.xml": `<Ui><Frame name="Host" parent="UIParent"><Layers><Layer level="ARTWORK">
          <Texture name="Art" alphaMode="ADD" desaturated="true" rotation="0.5"/>
        </Layer></Layers></Frame></Ui>`,
      }),
      measurer: fakeTextMeasurer,
      addon: "MyAddon",
      story: null,
    });
    expect(session.result().errors).toEqual([]);
    expect(lua.run("return Art:GetBlendMode(), Art:IsDesaturated(), Art:GetRotation()", "=art").values).toEqual(["ADD", true, 0.5]);
  });
});

describe("FontString", () => {
  const FONT = "local fs = UIParent:CreateFontString() fs:SetFont('Fonts\\\\FRIZQT__.TTF', 10, '')";

  it("formats text with string.format, also on a Button", async () => {
    const session = await run([
      FONT,
      "fs:SetFormattedText('%s has %d (%.1f)', 'Bob', 3, 2.55)",
      "print(fs:GetText())",
      "local b = CreateFrame('Button')",
      "b:SetFormattedText('%03d', 7)",
      "print(b:GetText())",
      "print(pcall(fs.SetFormattedText, fs, '%d', 'x'))",
    ]);
    expect(session.printed.slice(0, 2)).toEqual(["Bob has 3 (2.5)", "007"]);
    expect(session.printed[2]).toMatch(/^false\s/);
    expect(session.result().errors).toEqual([]);
  });

  it("stores non-space wrapping next to word wrapping", async () => {
    const session = await run([FONT, "print(fs:CanWordWrap(), fs:CanNonSpaceWrap())", "fs:SetWordWrap(false)", "fs:SetNonSpaceWrap(true)", "print(fs:CanWordWrap(), fs:CanNonSpaceWrap())"]);
    expect(session.printed).toEqual(["true false", "false true"]);
  });
});

describe("Frame", () => {
  it("stores user placement, resizability, resize bounds and keyboard propagation", async () => {
    const session = await run([
      "local f = CreateFrame('Frame')",
      "print(f:IsUserPlaced(), f:IsResizable(), f:GetPropagateKeyboardInput())",
      "print(f:GetResizeBounds())",
      "f:SetUserPlaced(true)",
      "f:SetResizable(true)",
      "f:SetPropagateKeyboardInput(true)",
      "f:SetResizeBounds(50, 40, 300, 200)",
      "print(f:IsUserPlaced(), f:IsResizable(), f:GetPropagateKeyboardInput())",
      "print(f:GetResizeBounds())",
      "f:SetResizeBounds(10, 20)",
      "print(f:GetResizeBounds())",
    ]);
    expect(session.printed).toEqual(["false false false", "0 0 nil nil", "true true true", "50 40 300 200", "10 20 nil nil"]);
    expect(session.result().errors).toEqual([]);
  });

  it("applies the XML resizable attribute", async () => {
    const session = await startPreview({
      lua,
      files: memoryFiles({ "MyAddon/MyAddon.toc": "F.xml", "MyAddon/F.xml": '<Ui><Frame name="Sizable" parent="UIParent" resizable="true"/></Ui>' }),
      measurer: fakeTextMeasurer,
      addon: "MyAddon",
      story: null,
    });
    expect(session.result().errors).toEqual([]);
    expect(lua.run("return Sizable:IsResizable()", "=xml").values).toEqual([true]);
  });

  it("resizes from the corner StartSizing names while the pointer moves, within the bounds, until StopMovingOrSizing", async () => {
    const session = await run([
      "local f = CreateFrame('Frame', 'F', UIParent)",
      "f:SetSize(100, 80)",
      "f:SetPoint('BOTTOMLEFT', UIParent, 'BOTTOMLEFT', 100, 100)",
      "f:SetResizeBounds(60, 60, 150, 200)",
      "f:SetResizable(true)",
    ]);
    const { input } = session.frames;
    const size = () => lua.run("return F:GetSize()", "=size").values;
    input.pointerMove(300, 300);
    lua.run("F:StartSizing()", "=start");
    expect(size()).toEqual([100, 80]);
    input.pointerMove(310, 280);
    expect(size()).toEqual([110, 100]);
    input.pointerMove(900, 900);
    expect(size()).toEqual([150, 60]);
    lua.run("F:StopMovingOrSizing()", "=stop");
    input.pointerMove(305, 305);
    expect(size()).toEqual([150, 60]);
    lua.run("F:StartSizing('TOPRIGHT')", "=start");
    input.pointerMove(295, 315);
    expect(size()).toEqual([140, 70]);
  });

  it("does not resize a frame that is not resizable and rejects a bad point", async () => {
    const session = await run(["local f = CreateFrame('Frame', 'F', UIParent)", "f:SetSize(100, 80)", "print(pcall(f.StartSizing, f, 'MIDDLE'))"]);
    expect(session.printed[0]).toMatch(/^false\s.*StartSizing/);
    session.frames.input.pointerMove(10, 10);
    lua.run("F:StartSizing()", "=start");
    session.frames.input.pointerMove(500, 500);
    expect(lua.run("return F:GetSize()", "=size").values).toEqual([100, 80]);
  });

  it("keeps attributes and runs OnAttributeChanged with the name and new value when one changes", async () => {
    const session = await run([
      "local f = CreateFrame('Frame')",
      "f:SetScript('OnAttributeChanged', function(self, name, value) print('changed', name, value, self == f) end)",
      "print(f:GetAttribute('type'))",
      "f:SetAttribute('type', 'macro')",
      "f:SetAttribute('type', 'macro')",
      "f:SetAttribute('count', 3)",
      "f:SetAttribute('flag', false)",
      "print(f:GetAttribute('type'), f:GetAttribute('count'), f:GetAttribute('flag'))",
      "f:SetAttribute('type', nil)",
      "print(f:GetAttribute('type'))",
      "print(pcall(f.SetAttribute, f, 3, 4))",
    ]);
    expect(session.printed.slice(0, 7)).toEqual([
      "nil",
      "changed type macro true",
      "changed count 3 true",
      "changed flag false true",
      "macro 3 false",
      "changed type nil true",
      "nil",
    ]);
    expect(session.printed[7]).toMatch(/^false\s.*SetAttribute/);
  });

  it("runs OnEvent for RegisterUnitEvent only for the units named", async () => {
    const session = await run(
      [
        "local f = CreateFrame('Frame')",
        "f:SetScript('OnEvent', function(self, event, unit) print(event, unit) end)",
        "print(f:RegisterUnitEvent('UNIT_HEALTH', 'player', 'target'))",
        "print(f:IsEventRegistered('UNIT_HEALTH'))",
        "local g = CreateFrame('Frame')",
        "g:SetScript('OnEvent', function(self, event, unit) print('g', event, unit) end)",
        "g:RegisterEvent('UNIT_HEALTH')",
        "local h = CreateFrame('Frame')",
        "h:SetScript('OnEvent', function(self, event, unit) print('h', event, unit) end)",
        "h:RegisterUnitEvent('UNIT_POWER_UPDATE', 'focus')",
        "h:RegisterEvent('UNIT_POWER_UPDATE')",
        "UnitEventFrame = f",
      ],
      [
        "Preview.FireEvent('UNIT_HEALTH', 'player')",
        "Preview.FireEvent('UNIT_HEALTH', 'party1')",
        "Preview.FireEvent('UNIT_HEALTH', 'target')",
        "Preview.FireEvent('UNIT_POWER_UPDATE', 'party2')",
        "UnitEventFrame:UnregisterEvent('UNIT_HEALTH')",
        "Preview.FireEvent('UNIT_HEALTH', 'player')",
        "UnitEventFrame:RegisterUnitEvent('UNIT_HEALTH', 'pet')",
        "UnitEventFrame:UnregisterAllEvents()",
        "UnitEventFrame:RegisterEvent('UNIT_HEALTH')",
        "Preview.FireEvent('UNIT_HEALTH', 'anyone')",
      ],
    );
    expect(session.printed).toEqual([
      "true",
      "true",
      "UNIT_HEALTH player",
      "g UNIT_HEALTH player",
      "g UNIT_HEALTH party1",
      "UNIT_HEALTH target",
      "g UNIT_HEALTH target",
      "h UNIT_POWER_UPDATE party2",
      "g UNIT_HEALTH player",
      "g UNIT_HEALTH anyone",
      "UNIT_HEALTH anyone",
    ]);
    expect(session.result().errors).toEqual([]);
  });
});

describe("IsForbidden", () => {
  it("is false on frames, regions and font objects", async () => {
    const session = await run([
      "local f = CreateFrame('Frame')",
      "print(f:IsForbidden(), f:CreateTexture():IsForbidden(), f:CreateFontString():IsForbidden(), f:CreateLine():IsForbidden(), CreateFont('F'):IsForbidden())",
      "print(CreateFrame('Button'):IsForbidden(), CreateFrame('EditBox'):IsForbidden(), CreateFrame('GameTooltip'):IsForbidden())",
    ]);
    expect(session.printed).toEqual(["false false false false false", "false false false"]);
  });
});
