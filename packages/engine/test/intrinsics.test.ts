import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createLuaRuntime, fakeTextMeasurer, startPreview, type WowLuaRuntime } from "../src/index.ts";
import { parseXml, readUi } from "../src/xml/index.ts";
import { memoryFiles } from "./fixtures/files.ts";

let lua: WowLuaRuntime;

beforeEach(async () => {
  lua = await createLuaRuntime();
});

afterEach(() => {
  lua.close();
});

const INTRINSIC = `<Ui>
  <Script>
    GlowMixin = {}
    function GlowMixin:PreLoad() print("intrinsic load", self:GetName()) end
    function GlowMixin:PostShow() print("intrinsic show", self:GetName()) end
    function GlowMixin:PreEnter() print("intrinsic enter") end
  </Script>
  <Button name="GlowButton" mixin="GlowMixin" intrinsic="true">
    <Size x="20" y="10"/>
    <KeyValues><KeyValue key="kind" value="glow"/></KeyValues>
    <Layers><Layer><Texture parentKey="Shine"/></Layer></Layers>
    <Scripts>
      <OnLoad method="PreLoad"/>
      <OnShow method="PostShow" intrinsicOrder="postcall"/>
      <OnEnter method="PreEnter" intrinsicOrder="precall"/>
    </Scripts>
  </Button>
</Ui>`;

function load(files: Record<string, string>) {
  const toc = Object.keys(files).join("\n");
  const prefixed = Object.fromEntries(Object.entries(files).map(([path, text]) => [`MyAddon/${path}`, text]));
  return startPreview({ lua, files: memoryFiles({ "MyAddon/MyAddon.toc": toc, ...prefixed }), measurer: fakeTextMeasurer, addon: "MyAddon", story: null });
}

describe("intrinsic frames", () => {
  it("builds an XML element named after an intrinsic as its base type, running the intrinsic's handlers around the instance's own", async () => {
    const session = await load({
      "Intrinsic.xml": INTRINSIC,
      "Use.xml": `<Ui><GlowButton name="Shiny" parent="UIParent">
        <Scripts>
          <OnLoad>print("own load")</OnLoad>
          <OnShow>print("own show")</OnShow>
        </Scripts>
      </GlowButton></Ui>`,
    });
    expect(session.result().errors).toEqual([]);
    expect(session.printed).toEqual(["intrinsic load Shiny", "own load", "own show", "intrinsic show Shiny"]);
    expect(lua.run("return Shiny:GetObjectType(), Shiny.kind, Shiny:GetWidth(), Shiny:GetNumRegions()", "=c").values).toEqual(["Button", "glow", 20, 1]);
  });

  it("builds an intrinsic with CreateFrame, with or without templates", async () => {
    const session = await load({
      "Intrinsic.xml": INTRINSIC,
      "Templates.xml": `<Ui><Frame name="TallTemplate" virtual="true"><Size y="40"/></Frame></Ui>`,
      "Core.lua": [
        "local a = CreateFrame('GlowButton', 'MadeA', UIParent)",
        "local b = CreateFrame('glowbutton', 'MadeB', UIParent, 'TallTemplate')",
        "print(a:GetObjectType(), a.kind, a:GetSize())",
        "print(b:GetObjectType(), b:GetSize())",
      ].join("\n"),
    });
    expect(session.result().errors).toEqual([]);
    expect(session.printed).toEqual(["intrinsic load MadeA", "intrinsic show MadeA", "intrinsic load MadeB", "intrinsic show MadeB", "Button glow 20 10", "Button 20 40"]);
  });

  it("keeps the intrinsic's handlers when Lua sets the script", async () => {
    const session = await load({
      "Intrinsic.xml": INTRINSIC,
      "Core.lua": [
        "local f = CreateFrame('GlowButton', 'Scripted', UIParent)",
        "f:Hide()",
        "f:SetScript('OnShow', function() print('lua show') end)",
        "print(f:GetScript('OnShow') ~= nil)",
        "f:Show()",
        "f:SetScript('OnShow', nil)",
        "f:Hide() f:Show()",
      ].join("\n"),
    });
    expect(session.result().errors).toEqual([]);
    expect(session.printed.slice(2)).toEqual(["true", "lua show", "intrinsic show Scripted", "intrinsic show Scripted"]);
  });

  it("applies an intrinsic once to an instance of a template that is itself that intrinsic", async () => {
    const session = await load({
      "Intrinsic.xml": INTRINSIC,
      "Use.xml": `<Ui>
        <GlowButton name="WideGlowTemplate" virtual="true"><Size x="60"/></GlowButton>
        <GlowButton name="Wide" parent="UIParent" inherits="WideGlowTemplate"/>
        <Button name="Plain" parent="UIParent" inherits="WideGlowTemplate"/>
      </Ui>`,
    });
    expect(session.result().errors).toEqual([]);
    expect(session.printed).toEqual(["intrinsic load Wide", "intrinsic show Wide", "intrinsic load Plain", "intrinsic show Plain"]);
    expect(lua.run("return Wide:GetNumRegions(), Wide:GetWidth(), Plain:GetNumRegions(), Plain:GetWidth(), Plain.kind", "=c").values).toEqual([1, 60, 1, 60, "glow"]);
  });

  it("lets the instance replace an intrinsic handler whose intrinsicOrder is none", async () => {
    const session = await load({
      "Use.xml": `<Ui>
        <Frame name="Plainish" intrinsic="true"><Scripts><OnLoad intrinsicOrder="none">print("intrinsic")</OnLoad></Scripts></Frame>
        <Plainish name="Replaced" parent="UIParent"><Scripts><OnLoad>print("own")</OnLoad></Scripts></Plainish>
        <Plainish name="Kept" parent="UIParent"/>
      </Ui>`,
    });
    expect(session.result().errors).toEqual([]);
    expect(session.printed).toEqual(["own", "intrinsic"]);
  });

  it("reads intrinsicOrder and rejects values other than precall, postcall and none", () => {
    const result = readUi(
      parseXml("I.xml", `<Ui><Frame name="X" intrinsic="true"><Scripts><OnShow method="A" intrinsicOrder="postcall"/><OnHide method="B" intrinsicOrder="later"/></Scripts></Frame></Ui>`),
    );
    expect(result.unrecognised).toEqual([]);
    expect(result.problems.map((problem) => problem.message)).toEqual(['I.xml:1: Invalid value "later" for attribute intrinsicOrder of <OnHide>']);
  });
});
