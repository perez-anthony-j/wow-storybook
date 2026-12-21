import type { FrameNode } from "@wow-storybook/contracts";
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

function run(...lines: string[]) {
  return startPreview({
    lua,
    files: memoryFiles({ "MyAddon/MyAddon.toc": "Core.lua", "MyAddon/Core.lua": lines.join("\n") }),
    measurer: fakeTextMeasurer,
    addon: "MyAddon",
    story: null,
  });
}

function named(nodes: readonly FrameNode[], name: string): FrameNode | undefined {
  return nodes.find((node) => node.name === name);
}

describe("GameTooltip frame type", () => {
  it("is created by CreateFrame with GameTooltipTemplate, hidden, in the TOOLTIP strata", async () => {
    const session = await run(
      "local tip = CreateFrame('GameTooltip', 'MyTip', UIParent, 'GameTooltipTemplate')",
      "print(tip:GetObjectType(), tip:IsObjectType('Frame'), tip:IsShown(), tip:GetFrameStrata(), tip:NumLines(), tip:IsForbidden())",
      "print(MyTip == tip, tip:GetOwner(), tip:GetAnchorType())",
    );
    expect(session.printed).toEqual(["GameTooltip true false TOOLTIP 0 false", "true nil nil 0 0"]);
    expect(session.result().errors).toEqual([]);
  });

  it("is created by an XML GameTooltip element that inherits the template", async () => {
    const session = await startPreview({
      lua,
      files: memoryFiles({
        "MyAddon/MyAddon.toc": "Tip.xml",
        "MyAddon/Tip.xml": '<Ui><GameTooltip name="XmlTip" inherits="GameTooltipTemplate" parent="UIParent"/></Ui>',
      }),
      measurer: fakeTextMeasurer,
      addon: "MyAddon",
      story: null,
    });
    expect(session.result().errors).toEqual([]);
    expect(named(session.result().snapshot.nodes, "XmlTip")?.objectType).toBe("GameTooltip");
  });

  it("names lines <name>TextLeft<n> and <name>TextRight<n> and sizes the tooltip to them on Show", async () => {
    const session = await run(
      "local tip = CreateFrame('GameTooltip', 'Tip', UIParent)",
      "tip:SetPoint('CENTER')",
      "tip:AddLine('Title', 1, 0, 0)",
      "tip:AddDoubleLine('Left', 'Right', 0, 1, 0, 0, 0, 1)",
      "print(tip:NumLines(), TipTextLeft1:GetText(), TipTextRight1:IsShown(), TipTextLeft2:GetText(), TipTextRight2:GetText(), TipTextRight2:IsShown())",
      "print(TipTextLeft1:GetTextColor())",
      "print(TipTextRight2:GetTextColor())",
      "tip:Show()",
      "print(tip:GetSize())",
    );
    expect(session.printed).toEqual(["2 Title false Left Right true", "1 0 0 1", "0 0 1 1", "114 46"]);
    expect(session.result().errors).toEqual([]);
  });

  it("leaves lines unnamed on an unnamed tooltip and reuses them after ClearLines", async () => {
    const session = await run(
      "local tip = CreateFrame('GameTooltip')",
      "tip:AddLine('one')",
      "tip:AddLine('two')",
      "tip:ClearLines()",
      "print(tip:NumLines())",
      "tip:AddLine('three')",
      "print(tip:NumLines(), tip:GetParent() == nil)",
    );
    expect(session.printed).toEqual(["0", "1 true"]);
    expect(session.result().errors).toEqual([]);
  });

  it("replaces the lines on SetText without showing the tooltip", async () => {
    const session = await run(
      "local tip = CreateFrame('GameTooltip', 'Tip', UIParent)",
      "tip:AddLine('old')",
      "tip:SetText('new', 1, 1, 1)",
      "print(tip:NumLines(), TipTextLeft1:GetText(), tip:IsShown())",
    );
    expect(session.printed).toEqual(["1 new false"]);
  });

  it("takes the first line's font from GameTooltipHeaderText and the others from GameTooltipText", async () => {
    const session = await run(
      "CreateFont('GameTooltipHeaderText'):SetFont('Fonts\\\\FRIZQT__.TTF', 14, '')",
      "CreateFont('GameTooltipText'):SetFont('Fonts\\\\ARIALN.TTF', 12, '')",
      "local tip = CreateFrame('GameTooltip', 'Tip', UIParent)",
      "tip:AddLine('a')",
      "tip:AddLine('b')",
      "print(TipTextLeft1:GetFont())",
      "print(TipTextLeft2:GetFont())",
      "print(TipTextLeft1:GetFontObject() == GameTooltipHeaderText, TipTextRight2:GetFontObject() == GameTooltipText)",
    );
    expect(session.printed).toEqual(["Fonts\\FRIZQT__.TTF 14 ", "Fonts\\ARIALN.TTF 12 ", "true true"]);
  });

  it("clears its lines and owner on Hide and FadeOut and runs OnTooltipCleared and OnHide", async () => {
    const session = await run(
      "local owner = CreateFrame('Frame', 'Owner', UIParent)",
      "local tip = CreateFrame('GameTooltip', 'Tip', UIParent)",
      "tip:SetScript('OnTooltipCleared', function() print('cleared') end)",
      "tip:SetScript('OnHide', function() print('hidden') end)",
      "tip:SetOwner(owner, 'ANCHOR_RIGHT')",
      "tip:AddLine('x')",
      "tip:Show()",
      "tip:FadeOut()",
      "print(tip:IsShown(), tip:NumLines(), tip:GetOwner())",
    );
    expect(session.printed).toEqual(["cleared", "cleared", "hidden", "false 0 nil"]);
    expect(session.result().errors).toEqual([]);
  });

  it("clears the lines for each data setter", async () => {
    const session = await run(
      "local tip = CreateFrame('GameTooltip', 'Tip', UIParent)",
      "tip:SetScript('OnTooltipCleared', function() print('cleared') end)",
      "for _, call in ipairs({ 'SetHyperlink', 'SetItemByID', 'SetSpellByID', 'SetUnit', 'SetBagItem', 'SetInventoryItem' }) do",
      "  tip:AddLine('x')",
      "  tip[call](tip, 1, 2)",
      "  print(call, tip:NumLines())",
      "end",
    );
    expect(session.printed.filter((line) => line !== "cleared")).toEqual([
      "SetHyperlink 0",
      "SetItemByID 0",
      "SetSpellByID 0",
      "SetUnit 0",
      "SetBagItem 0",
      "SetInventoryItem 0",
    ]);
  });
});

describe("GameTooltip owner and anchoring", () => {
  const OWNER = [
    "local owner = CreateFrame('Frame', 'Owner', UIParent)",
    "owner:SetSize(40, 20)",
    "owner:SetPoint('CENTER')",
    "local tip = CreateFrame('GameTooltip', 'Tip', UIParent)",
    "tip:SetSize(30, 10)",
  ];

  it("anchors beside the owner by anchor type and offsets", async () => {
    const session = await run(
      ...OWNER,
      "tip:SetOwner(owner, 'ANCHOR_RIGHT', 5, 7)",
      "print(tip:IsOwned(owner), tip:IsOwned(UIParent), tip:GetOwner() == owner, tip:GetAnchorType())",
      "print(tip:GetLeft() - owner:GetRight(), tip:GetBottom() - owner:GetTop())",
      "tip:SetAnchorType('ANCHOR_TOP')",
      "print(tip:GetBottom() - owner:GetTop(), tip:GetNumPoints())",
      "tip:SetAnchorType('ANCHOR_PRESERVE')",
      "print(tip:GetNumPoints(), tip:GetAnchorType())",
      "tip:SetAnchorType('ANCHOR_NONE')",
      "print(tip:GetNumPoints())",
    );
    expect(session.printed).toEqual(["true false true ANCHOR_RIGHT 5 7", "5 7", "0 1", "1 ANCHOR_PRESERVE 0 0", "0"]);
    expect(session.result().errors).toEqual([]);
  });

  it("puts ANCHOR_CURSOR at the pointer, at the screen centre before it has moved", async () => {
    const session = await run(...OWNER, "tip:SetOwner(owner, 'ANCHOR_CURSOR')", "print(tip:GetLeft(), tip:GetBottom())");
    const { width, height } = session.frames.screen;
    expect(session.printed).toEqual([`${width / 2} ${height / 2}`]);
    session.frames.input.pointerMove(100, 200);
    lua.run("Tip:SetAnchorType('ANCHOR_CURSOR') print(Tip:GetLeft(), Tip:GetBottom())", "=cursor");
    expect(session.printed[1]).toBe("100 200");
  });

  it("rejects an owner that is not a frame", async () => {
    const session = await run(...OWNER, "print(pcall(tip.SetOwner, tip, 'NoSuchFrame'))", "print(pcall(tip.SetOwner, tip, tip:CreateTexture()))");
    expect(session.printed[0]).toMatch(/^false\s.*SetOwner/);
    expect(session.printed[1]).toMatch(/^false\s.*SetOwner/);
  });

  it("keeps the minimum width, the force flag and the padding, and sizes by them", async () => {
    const session = await run(
      "local tip = CreateFrame('GameTooltip', 'Tip', UIParent)",
      "print(tip:GetMinimumWidth())",
      "print(tip:GetPadding())",
      "tip:SetMinimumWidth(200, true)",
      "tip:SetPadding(4, 6, 8, 10)",
      "print(tip:GetMinimumWidth())",
      "print(tip:GetPadding())",
      "tip:AddLine('ab')",
      "tip:Show()",
      "print(tip:GetSize())",
    );
    expect(session.printed).toEqual(["0 false", "0 0 0 0", "200 true", "4 6 8 10", "212 48"]);
  });
});
