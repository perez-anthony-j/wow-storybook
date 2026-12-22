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

  it("is true once SetForbidden marks a frame or region", async () => {
    const session = await run([
      "local f = CreateFrame('Frame')",
      "local t = f:CreateTexture()",
      "f:SetForbidden()",
      "t:SetForbidden()",
      "print(f:IsForbidden(), t:IsForbidden(), CreateFrame('Frame'):IsForbidden())",
    ]);
    expect(session.printed).toEqual(["true true false"]);
    expect(session.result().errors).toEqual([]);
  });
});

function loadXml(xml: string) {
  return startPreview({
    lua,
    files: memoryFiles({ "MyAddon/MyAddon.toc": "F.xml", "MyAddon/F.xml": xml }),
    measurer: fakeTextMeasurer,
    addon: "MyAddon",
    story: null,
  });
}

describe("Texture tiling and pixel snapping", () => {
  it("stores tiling, pixel snapping and the texel snapping bias", async () => {
    const session = await run([
      "local t = UIParent:CreateTexture()",
      "print(t:GetHorizTile(), t:GetVertTile(), t:IsSnappingToPixelGrid(), t:GetTexelSnappingBias())",
      "t:SetHorizTile(true)",
      "t:SetVertTile(1)",
      "t:SetSnapToPixelGrid(false)",
      "t:SetTexelSnappingBias(0.25)",
      "print(t:GetHorizTile(), t:GetVertTile(), t:IsSnappingToPixelGrid(), t:GetTexelSnappingBias())",
      "print(pcall(t.SetTexelSnappingBias, t, 'x'))",
    ]);
    expect(session.printed.slice(0, 2)).toEqual(["false false true 0", "true true false 0.25"]);
    expect(session.printed[2]).toMatch(/^false\s.*SetTexelSnappingBias/);
  });

  it("applies the XML horizTile, vertTile, snapToPixelGrid and texelSnappingBias attributes", async () => {
    const session = await loadXml(`<Ui><Frame name="Host" parent="UIParent"><Layers><Layer>
      <Texture name="Tiled" horizTile="true" vertTile="true" snapToPixelGrid="false" texelSnappingBias="0.0"/>
    </Layer></Layers></Frame></Ui>`);
    expect(session.result().errors).toEqual([]);
    expect(session.result().notModelled).toEqual([]);
    expect(lua.run("return Tiled:GetHorizTile(), Tiled:GetVertTile(), Tiled:IsSnappingToPixelGrid(), Tiled:GetTexelSnappingBias()", "=t").values).toEqual([true, true, false, 0]);
  });
});

describe("Ignoring the parent's alpha and scale", () => {
  it("leaves the parent out of the effective alpha and scale, and out of the layout", async () => {
    const session = await run([
      "local p = CreateFrame('Frame', nil, UIParent)",
      "p:SetScale(2)",
      "p:SetAlpha(0.5)",
      "local c = CreateFrame('Frame', nil, p)",
      "c:SetSize(10, 10)",
      "c:SetPoint('BOTTOMLEFT', UIParent, 'BOTTOMLEFT', 5, 5)",
      "print(c:IsIgnoringParentScale(), c:IsIgnoringParentAlpha(), c:GetEffectiveScale(), c:GetEffectiveAlpha())",
      "c:SetIgnoreParentScale(true)",
      "c:SetIgnoreParentAlpha(true)",
      "print(c:IsIgnoringParentScale(), c:IsIgnoringParentAlpha(), c:GetEffectiveScale(), c:GetEffectiveAlpha())",
      "print(c:GetRect())",
      "local t = p:CreateTexture()",
      "t:SetIgnoreParentAlpha(true)",
      "print(t:GetEffectiveAlpha(), t:IsIgnoringParentAlpha())",
    ]);
    expect(session.printed).toEqual(["false false 2 0.5", "true true 1 1", "5 5 10 10", "1 true"]);
  });

  it("applies the XML ignoreParentAlpha and ignoreParentScale attributes", async () => {
    const session = await loadXml('<Ui><Frame name="Loose" parent="UIParent" ignoreParentAlpha="true" ignoreParentScale="true"/></Ui>');
    expect(session.result().notModelled).toEqual([]);
    expect(lua.run("return Loose:IsIgnoringParentAlpha(), Loose:IsIgnoringParentScale()", "=l").values).toEqual([true, true]);
  });
});

describe("Frame levels from the parent", () => {
  it("puts a frame using its parent's level at that level, and its children one above", async () => {
    const session = await run([
      "local p = CreateFrame('Frame', nil, UIParent)",
      "p:SetFrameLevel(5)",
      "local c = CreateFrame('Frame', nil, p)",
      "local g = CreateFrame('Frame', nil, c)",
      "print(c:IsUsingParentLevel(), c:GetFrameLevel(), g:GetFrameLevel())",
      "c:SetUsingParentLevel(true)",
      "print(c:IsUsingParentLevel(), c:GetFrameLevel(), g:GetFrameLevel())",
      "p:SetFrameLevel(8)",
      "print(c:GetFrameLevel(), g:GetFrameLevel())",
    ]);
    expect(session.printed).toEqual(["false 6 7", "true 5 6", "8 9"]);
  });

  it("applies the XML useParentLevel attribute", async () => {
    const session = await loadXml('<Ui><Frame name="Outer" parent="UIParent" frameLevel="3"><Frames><Frame name="Inner" useParentLevel="true"/></Frames></Frame></Ui>');
    expect(session.result().notModelled).toEqual([]);
    expect(lua.run("return Inner:GetFrameLevel(), Inner:IsUsingParentLevel()", "=l").values).toEqual([3, true]);
  });
});

describe("Mouse clicks and motion", () => {
  it("enables clicks and motion together with EnableMouse and apart with their own setters", async () => {
    const session = await run([
      "local f = CreateFrame('Frame')",
      "print(f:IsMouseEnabled(), f:IsMouseClickEnabled(), f:IsMouseMotionEnabled())",
      "f:EnableMouse(true)",
      "print(f:IsMouseEnabled(), f:IsMouseClickEnabled(), f:IsMouseMotionEnabled())",
      "f:SetMouseClickEnabled(false)",
      "print(f:IsMouseEnabled(), f:IsMouseClickEnabled(), f:IsMouseMotionEnabled())",
      "f:SetMouseMotionEnabled(false)",
      "print(f:IsMouseEnabled(), f:IsMouseClickEnabled(), f:IsMouseMotionEnabled())",
    ]);
    expect(session.printed).toEqual(["false false false", "true true true", "true false true", "false false false"]);
  });

  it("applies the XML enableMouseClicks and enableMouseMotion attributes", async () => {
    const session = await loadXml('<Ui><Frame name="Clicky" parent="UIParent" enableMouseClicks="true" enableMouseMotion="false"/></Ui>');
    expect(session.result().notModelled).toEqual([]);
    expect(lua.run("return Clicky:IsMouseClickEnabled(), Clicky:IsMouseMotionEnabled()", "=m").values).toEqual([true, false]);
  });
});

describe("Frame flags", () => {
  it("stores the saved-position, render-layer flattening, hyperlink, clamp-inset and gamepad settings", async () => {
    const session = await run([
      "local f = CreateFrame('Frame')",
      "print(f:GetDontSavePosition(), f:GetFlattensRenderLayers(), f:GetHyperlinksEnabled(), f:IsGamePadButtonEnabled(), f:IsGamePadStickEnabled())",
      "print(f:GetClampRectInsets())",
      "f:SetDontSavePosition(true)",
      "f:SetFlattensRenderLayers(true)",
      "f:SetHyperlinksEnabled(true)",
      "f:EnableGamePadButton(true)",
      "f:EnableGamePadStick(true)",
      "f:SetClampRectInsets(1, -2, 3, -4)",
      "print(f:GetDontSavePosition(), f:GetFlattensRenderLayers(), f:GetHyperlinksEnabled(), f:IsGamePadButtonEnabled(), f:IsGamePadStickEnabled())",
      "print(f:GetClampRectInsets())",
      "print(pcall(f.SetClampRectInsets, f, 1, 2))",
    ]);
    expect(session.printed.slice(0, 4)).toEqual(["false false false false false", "0 0 0 0", "true true true true true", "1 -2 3 -4"]);
    expect(session.printed[4]).toMatch(/^false\s.*SetClampRectInsets/);
  });

  it("applies the XML dontSavePosition, flattenRenderLayers and hyperlinksEnabled attributes", async () => {
    const session = await loadXml('<Ui><Frame name="Flags" parent="UIParent" dontSavePosition="true" flattenRenderLayers="true" hyperlinksEnabled="true"/></Ui>');
    expect(session.result().notModelled).toEqual([]);
    expect(lua.run("return Flags:GetDontSavePosition(), Flags:GetFlattensRenderLayers(), Flags:GetHyperlinksEnabled()", "=f").values).toEqual([true, true, true]);
  });

  it("clears attributes and sets them without OnAttributeChanged", async () => {
    const session = await run([
      "local f = CreateFrame('Frame')",
      "f:SetScript('OnAttributeChanged', function(self, name, value) print('changed', name, value) end)",
      "f:SetAttributeNoHandler('a', 1)",
      "print(f:GetAttribute('a'))",
      "f:ClearAttribute('a')",
      "print(f:GetAttribute('a'))",
    ]);
    expect(session.printed).toEqual(["1", "changed a nil", "nil"]);
  });

  it("desaturates every texture under a frame, optionally leaving the frame's own", async () => {
    const session = await run([
      "local f = CreateFrame('Frame')",
      "local own = f:CreateTexture()",
      "local child = CreateFrame('Frame', nil, f)",
      "local deep = child:CreateTexture()",
      "f:DesaturateHierarchy(1)",
      "print(own:GetDesaturation(), deep:GetDesaturation())",
      "f:DesaturateHierarchy(0.5, true)",
      "print(own:GetDesaturation(), deep:GetDesaturation())",
    ]);
    expect(session.printed).toEqual(["1 1", "1 0.5"]);
  });
});

describe("Points", () => {
  it("finds a point by name and moves, sets and clears the offsets of all points", async () => {
    const session = await run([
      "local f = CreateFrame('Frame', 'Pointed', UIParent)",
      "f:SetPoint('TOPLEFT', 10, -10)",
      "f:SetPoint('BOTTOMRIGHT', -5, 5)",
      "local point, relative, relativePoint, x, y = f:GetPointByName('BOTTOMRIGHT')",
      "print(point, relative == UIParent, relativePoint, x, y)",
      "print(f:GetPointByName('CENTER'))",
      "f:AdjustPointsOffset(1, 2)",
      "print(select(4, f:GetPoint(1)), select(5, f:GetPoint(1)), select(4, f:GetPoint(2)), select(5, f:GetPoint(2)))",
      "f:SetPointsOffset(3, 4)",
      "print(select(4, f:GetPoint(1)), select(5, f:GetPoint(2)))",
      "f:ClearPointsOffset()",
      "print(select(4, f:GetPoint(1)), select(5, f:GetPoint(2)))",
    ]);
    expect(session.printed).toEqual(["BOTTOMRIGHT true BOTTOMRIGHT -5 5", "nil", "11 -8 -4 7", "3 4", "0 0"]);
  });

  it("reports the scaled rect, whether the rect is valid, and whether the mouse is over the region", async () => {
    const session = await run([
      "local f = CreateFrame('Frame', 'Hover', UIParent)",
      "print(f:IsRectValid())",
      "f:SetScale(2)",
      "f:SetSize(50, 20)",
      "f:SetPoint('BOTTOMLEFT', UIParent, 'BOTTOMLEFT', 10, 10)",
      "print(f:IsRectValid(), f:GetScaledRect())",
      "print(f:IsProtected())",
    ]);
    expect(session.printed).toEqual(["false", "true 20 20 100 40", "false false"]);
    session.frames.input.pointerMove(30, 30);
    expect(lua.run("return Hover:IsMouseOver()", "=m").values).toEqual([true]);
    session.frames.input.pointerMove(15, 30);
    expect(lua.run("return Hover:IsMouseOver(), Hover:IsMouseOver(0, 0, -10, 0)", "=m").values).toEqual([false, true]);
  });
});

describe("EditBox settings", () => {
  it("stores history lines, password mode and indented word wrap, and sets numbers as text", async () => {
    const session = await run([
      "local e = CreateFrame('EditBox')",
      "e:SetFont('Fonts\\\\FRIZQT__.TTF', 10, '')",
      "print(e:GetHistoryLines(), e:IsPassword(), e:GetIndentedWordWrap())",
      "e:SetHistoryLines(5)",
      "e:SetPassword(true)",
      "e:SetIndentedWordWrap(true)",
      "e:SetNumber(42)",
      "print(e:GetHistoryLines(), e:IsPassword(), e:GetIndentedWordWrap(), e:GetText(), e:GetNumber())",
    ]);
    expect(session.printed).toEqual(["0 false false", "5 true true 42 42"]);
  });

  it("shows a password box's text as one * per character", async () => {
    const session = await run(["local e = CreateFrame('EditBox', 'Secret', UIParent)", "e:SetFont('Fonts\\\\FRIZQT__.TTF', 10, '')", "e:SetText('abc')", "e:SetPassword(true)"]);
    const { nodes } = session.frames.snapshot();
    const box = nodes.find((candidate) => candidate.name === "Secret");
    const text = nodes.find((candidate) => candidate.parentId === box?.id && candidate.objectType === "FontString");
    expect(text?.text).toBe("***");
    expect(lua.run("return Secret:GetText()", "=t").values).toEqual(["abc"]);
  });

  it("applies the XML historyLines attribute", async () => {
    const session = await loadXml('<Ui><EditBox name="Box" parent="UIParent" historyLines="3"/></Ui>');
    expect(session.result().notModelled).toEqual([]);
    expect(lua.run("return Box:GetHistoryLines()", "=h").values).toEqual([3]);
  });
});

describe("StatusBar reverse fill", () => {
  it("fills from the right or top when reversed", async () => {
    const session = await run([
      "local s = CreateFrame('StatusBar', nil, UIParent)",
      "s:SetSize(100, 10)",
      "s:SetPoint('BOTTOMLEFT', UIParent, 'BOTTOMLEFT', 0, 0)",
      "s:SetStatusBarTexture('bar')",
      "s:SetMinMaxValues(0, 4)",
      "s:SetValue(1)",
      "print(s:GetReverseFill(), s:GetStatusBarTexture():GetRect())",
      "s:SetReverseFill(true)",
      "print(s:GetReverseFill(), s:GetStatusBarTexture():GetRect())",
    ]);
    expect(session.printed).toEqual(["false 0 0 25 10", "true 75 0 25 10"]);
  });
});

describe("FontString sizing", () => {
  const FONT = "local fs = UIParent:CreateFontString() fs:SetFont('Fonts\\\\FRIZQT__.TTF', 10, '')";

  it("reports truncation when the text does not fit its width or its line limit", async () => {
    const session = await run([
      FONT,
      "fs:SetText('abcdef')",
      "print(fs:IsTruncated())",
      "fs:SetWidth(20)",
      "fs:SetWordWrap(false)",
      "print(fs:IsTruncated())",
      "fs:SetWordWrap(true)",
      "fs:SetText('ab cd ef')",
      "fs:SetMaxLines(2)",
      "print(fs:IsTruncated())",
      "fs:SetMaxLines(0)",
      "print(fs:IsTruncated())",
    ]);
    expect(session.printed).toEqual(["false", "true", "true", "false"]);
  });

  it("changes the font height, the text scale, and clears the text", async () => {
    const session = await run([
      FONT,
      "print(fs:GetFontHeight(), fs:GetLineHeight(), fs:GetTextScale())",
      "fs:SetFontHeight(14)",
      "print(fs:GetFontHeight(), (select(2, fs:GetFont())))",
      "fs:SetTextHeight(16)",
      "print(fs:GetFontHeight())",
      "fs:SetTextScale(2)",
      "print(fs:GetTextScale())",
      "fs:SetText('x')",
      "fs:ClearText()",
      "print(fs:GetText() == '')",
    ]);
    expect(session.printed).toEqual(["10 10 1", "14 14", "16", "2", "true"]);
  });

  it("sizes itself to its text with SetTextToFit", async () => {
    const session = await run([FONT, "fs:SetWidth(20)", "fs:SetTextToFit('ab cd ef')", "print(fs:GetText(), fs:GetHeight())"]);
    expect(session.printed).toEqual(["ab cd ef 30"]);
  });
});

describe("Button atlases and text size", () => {
  it("sets state textures from atlases and clears them", async () => {
    const session = await run([
      "local b = CreateFrame('Button')",
      "b:SetNormalAtlas('normal-atlas')",
      "b:SetPushedAtlas('pushed-atlas')",
      "b:SetHighlightAtlas('hl-atlas')",
      "b:SetDisabledAtlas('disabled-atlas')",
      "print(b:GetNormalTexture():GetAtlas(), b:GetPushedTexture():GetAtlas(), b:GetHighlightTexture():GetAtlas(), b:GetDisabledTexture():GetAtlas())",
      "b:ClearNormalTexture()",
      "b:ClearPushedTexture()",
      "b:ClearHighlightTexture()",
      "b:ClearDisabledTexture()",
      "print(b:GetNormalTexture(), b:GetPushedTexture(), b:GetHighlightTexture(), b:GetDisabledTexture())",
    ]);
    expect(session.printed).toEqual(["normal-atlas pushed-atlas hl-atlas disabled-atlas", "nil nil nil nil"]);
  });

  it("measures its text and offsets it while pushed", async () => {
    const session = await run([
      "local b = CreateFrame('Button', 'Pushy', UIParent)",
      "b:SetSize(100, 20)",
      "b:SetPoint('BOTTOMLEFT', UIParent, 'BOTTOMLEFT', 0, 0)",
      "print(b:GetTextWidth(), b:GetTextHeight())",
      "b:SetText('abcd')",
      "print(b:GetTextWidth(), b:GetTextHeight(), b:GetPushedTextOffset())",
      "b:SetPushedTextOffset(2, -1)",
      "print(b:GetPushedTextOffset())",
      "print(b:GetFontString():GetLeft(), b:GetFontString():GetBottom())",
      "b:SetButtonState('PUSHED')",
      "print(b:GetFontString():GetLeft(), b:GetFontString():GetBottom())",
    ]);
    expect(session.printed).toEqual(["0 0", "24 12 0 0", "2 -1", "38 4", "40 3"]);
  });

  it("applies the XML PushedTextOffset", async () => {
    const session = await loadXml('<Ui><Button name="Off" parent="UIParent"><PushedTextOffset x="1" y="-1"/></Button></Ui>');
    expect(session.result().notModelled).toEqual([]);
    expect(lua.run("return Off:GetPushedTextOffset()", "=o").values).toEqual([1, -1]);
  });
});

describe("XML frame attributes and masks", () => {
  it("sets the frame attributes of <Attributes> by their type", async () => {
    const session = await loadXml(`<Ui><Frame name="Attr" parent="UIParent"><Attributes>
      <Attribute name="count" type="number" value="3"/>
      <Attribute name="flag" type="boolean" value="true"/>
      <Attribute name="label" value="hi"/>
      <Attribute name="bad" type="number" value="x"/>
    </Attributes></Frame></Ui>`);
    expect(session.result().notModelled).toEqual([]);
    expect(session.result().errors.map((error) => error.message)).toEqual([expect.stringContaining('Attribute "bad" value "x" is not a number')]);
    expect(lua.run("return Attr:GetAttribute('count'), Attr:GetAttribute('flag'), Attr:GetAttribute('label'), Attr:GetAttribute('bad')", "=a").values).toEqual([3, true, "hi", null]);
  });

  it("adds a mask texture to the textures its <MaskedTextures> name", async () => {
    const session = await loadXml(`<Ui><Frame name="Masked" parent="UIParent"><Layers><Layer>
      <Texture parentKey="Icon"/>
      <MaskTexture parentKey="Mask"><MaskedTextures><MaskedTexture childKey="Icon"/><MaskedTexture childKey="Nothing"/></MaskedTextures></MaskTexture>
    </Layer></Layers></Frame></Ui>`);
    expect(session.result().notModelled).toEqual([]);
    expect(session.result().errors.map((error) => error.message)).toEqual([expect.stringContaining('MaskedTexture childKey "Nothing" is not a texture')]);
    expect(lua.run("return Masked.Icon:GetNumMaskTextures(), Masked.Icon:GetMaskTexture(1) == Masked.Mask", "=m").values).toEqual([1, true]);
  });
});

describe("Texture wrap modes", () => {
  it("takes wrap modes with SetTexture and from the XML hWrapMode and vWrapMode attributes", async () => {
    const session = await loadXml(`<Ui><Frame name="Wrapped" parent="UIParent"><Layers><Layer>
      <Texture parentKey="Art" file="Interface\\Art" hWrapMode="CLAMPTOBLACKADDITIVE" vWrapMode="REPEAT"/>
    </Layer></Layers></Frame></Ui>`);
    expect(session.result().notModelled).toEqual([]);
    expect(session.result().errors).toEqual([]);
    expect(lua.run("return Wrapped.Art:GetTexture(), Wrapped.Art:SetTexture('x', 'MIRROR', 'CLAMP', 'LINEAR'), pcall(Wrapped.Art.SetTexture, Wrapped.Art, 'x', 'WOBBLE')", "=w").values.slice(0, 3)).toEqual([
      "Interface\\Art",
      true,
      false,
    ]);
  });
});

describe("Mouse registrations and focus", () => {
  it("runs OnMouseDown and OnMouseUp only for the transitions RegisterForMouse names", async () => {
    const session = await run([
      "local b = CreateFrame('Button', 'Mousy', UIParent)",
      "b:SetSize(50, 50)",
      "b:SetPoint('BOTTOMLEFT', UIParent, 'BOTTOMLEFT', 0, 0)",
      "b:SetScript('OnMouseDown', function(self, button) print('down', button) end)",
      "b:SetScript('OnMouseUp', function(self, button) print('up', button) end)",
      "b:RegisterForMouse('RightButtonUp', 'LeftButtonDown')",
      "print(pcall(b.RegisterForMouse, b, 'Sideways'))",
    ]);
    const { input } = session.frames;
    input.pointerDown(10, 10, "LeftButton");
    input.pointerUp(10, 10, "LeftButton");
    input.pointerDown(10, 10, "RightButton");
    input.pointerUp(10, 10, "RightButton");
    expect(session.printed[0]).toMatch(/^false\s.*RegisterForMouse/);
    expect(session.printed.slice(1)).toEqual(["down LeftButton", "up RightButton"]);
  });

  it("knows whether a frame has the mouse motion focus", async () => {
    const session = await run(["local f = CreateFrame('Frame', 'Focus', UIParent)", "f:SetSize(50, 50)", "f:SetPoint('BOTTOMLEFT', UIParent, 'BOTTOMLEFT', 0, 0)", "f:EnableMouse(true)"]);
    expect(lua.run("return Focus:IsMouseMotionFocus()", "=f").values).toEqual([false]);
    session.frames.input.pointerMove(10, 10);
    expect(lua.run("return Focus:IsMouseMotionFocus()", "=f").values).toEqual([true]);
  });
});

describe("Client calling conventions", () => {
  it("clears the atlas when SetAtlas is given nil and takes boolean wrap modes in SetTexture", async () => {
    const session = await run([
      "local t = UIParent:CreateTexture()",
      "t:SetAtlas('checkmark')",
      "t:SetAtlas(nil)",
      "print(t:GetAtlas(), pcall(t.SetAtlas, t, 5))",
      "t:SetTexture('Interface/Tile', true, false)",
      "print(t:GetTexture())",
    ]);
    expect(session.printed[0]).toMatch(/^nil false .*SetAtlas/);
    expect(session.printed[1]).toBe("Interface/Tile");
    expect(session.result().errors).toEqual([]);
  });

  it("hands out the shared metatables of frames and buttons", async () => {
    const session = await run([
      "local frames, buttons = GetFrameMetatable(), GetButtonMetatable()",
      "print(getmetatable(CreateFrame('Frame')) == frames, getmetatable(CreateFrame('Button')) == buttons, type(frames.__index.SetPoint), type(buttons.__index.SetText), frames.__index.SetText)",
    ]);
    expect(session.printed).toEqual(["true true function function nil"]);
  });

  it("tells widgets and frames apart from other values with C_Widget", async () => {
    const session = await run([
      "local f = CreateFrame('Frame')",
      "local t = f:CreateTexture()",
      "print(C_Widget.IsWidget(f), C_Widget.IsWidget(t), C_Widget.IsWidget(CreateFont('Plain')), C_Widget.IsWidget({}), C_Widget.IsWidget(nil))",
      "print(C_Widget.IsFrameWidget(f), C_Widget.IsFrameWidget(t), C_Widget.IsFrameWidget('UIParent'))",
    ]);
    expect(session.printed).toEqual(["true true true false false", "true false false"]);
  });

  it("lets frames hold gamepad scripts", async () => {
    const session = await run([
      "local f = CreateFrame('Frame')",
      "local held = true",
      "for _, script in ipairs({ 'OnGamePadButtonDown', 'OnGamePadButtonUp', 'OnGamePadStick' }) do f:SetScript(script, print) held = held and f:HasScript(script) end",
      "print(held, f:GetScript('OnGamePadStick') == print)",
    ]);
    expect(session.printed).toEqual(["true true"]);
    expect(session.result().errors).toEqual([]);
  });
});

describe("Cooldown", () => {
  it("is a frame that keeps its cooldown times in milliseconds and its drawing settings", async () => {
    const session = await run([
      "local c = CreateFrame('Cooldown', 'Cd', UIParent)",
      "print(c:GetObjectType(), c:IsObjectType('Frame'), c:GetCooldownTimes())",
      "c:SetCooldown(10, 5)",
      "print(c:GetCooldownTimes())",
      "print(c:GetCooldownDuration())",
      "c:Clear()",
      "print(c:GetCooldownTimes())",
      "c:SetDrawEdge(true) c:SetDrawSwipe(false) c:SetDrawBling(false) c:SetHideCountdownNumbers(true) c:SetReverse(true)",
      "print(c:GetDrawEdge(), c:GetDrawSwipe(), c:GetDrawBling(), c:GetHideCountdownNumbers(), c:GetReverse())",
      "c:Pause() print(c:IsPaused()) c:Resume() print(c:IsPaused())",
      "c:SetSwipeColor(0, 0, 0, 0.5) c:SetSwipeTexture('Interface/Swipe') c:SetEdgeTexture('Interface/Edge') c:SetBlingTexture('Interface/Bling') c:SetUseCircularEdge(true) c:SetEdgeScale(2)",
      "print(c:GetEdgeScale())",
    ]);
    expect(session.printed).toEqual(["Cooldown true 0 0", "10000 5000", "5000", "0 0", "true false false true true", "true", "false", "2"]);
    expect(session.result().errors).toEqual([]);
  });
});
