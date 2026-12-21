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

function preview(toc: string, files: Record<string, string>) {
  const addonFiles: Record<string, string> = { "MyAddon/MyAddon.toc": toc };
  for (const [path, text] of Object.entries(files)) addonFiles[`MyAddon/${path}`] = text;
  return startPreview({ lua, files: memoryFiles(addonFiles), measurer: fakeTextMeasurer, addon: "MyAddon", story: null });
}

function node(nodes: readonly FrameNode[], name: string): FrameNode {
  const found = nodes.find((candidate) => candidate.name === name);
  if (found === undefined) throw new Error(`no node named ${name}`);
  return found;
}

const BUTTON_TEMPLATE = `<Ui>
  <Button name="MyButtonTemplate" virtual="true">
    <Size x="120" y="24"/>
    <Layers>
      <Layer level="BACKGROUND">
        <Texture parentKey="Bg" setAllPoints="true">
          <Color r="0" g="0" b="0" a="0.5"/>
        </Texture>
      </Layer>
      <Layer level="OVERLAY">
        <FontString parentKey="Label" font="Fonts\\FRIZQT__.TTF" text="Go">
          <FontHeight val="12"/>
          <Anchors>
            <Anchor point="LEFT" x="4"/>
          </Anchors>
        </FontString>
      </Layer>
    </Layers>
    <NormalTexture file="Interface\\Buttons\\UI-Panel-Button-Up"/>
  </Button>
  <Button name="MyXmlButton" parent="UIParent" inherits="MyButtonTemplate">
    <Anchors>
      <Anchor point="CENTER"/>
    </Anchors>
  </Button>
</Ui>`;

describe("XML templates", () => {
  it("gives a button template's size and child regions to frames from XML and from CreateFrame", async () => {
    const session = await preview("Templates.xml\nCore.lua", {
      "Templates.xml": BUTTON_TEMPLATE,
      "Core.lua": [
        "local b = CreateFrame('Button', 'MyLuaButton', UIParent, 'MyButtonTemplate')",
        "b:SetPoint('TOPLEFT', 10, -10)",
        "for _, button in ipairs({ MyXmlButton, b }) do",
        "  print(button:GetName(), button.Bg:GetObjectType(), (button.Bg:GetDrawLayer()), button.Label:GetText(), button:GetNormalTexture():GetTexture(), button:GetSize())",
        "end",
      ].join("\n"),
    });
    expect(session.result().errors).toEqual([]);
    expect(session.printed).toEqual([
      "MyXmlButton Texture BACKGROUND Go Interface\\Buttons\\UI-Panel-Button-Up 120 24",
      "MyLuaButton Texture BACKGROUND Go Interface\\Buttons\\UI-Panel-Button-Up 120 24",
    ]);
    const { nodes } = session.result().snapshot;
    expect(node(nodes, "MyXmlButton").rect).toEqual({ left: (1365.33 - 120) / 2, bottom: (768 - 24) / 2, width: 120, height: 24 });
    expect(node(nodes, "MyLuaButton").rect).toEqual({ left: 10, bottom: 768 - 10 - 24, width: 120, height: 24 });
    const xmlButton = node(nodes, "MyXmlButton");
    const background = nodes.find((candidate) => candidate.parentId === xmlButton.id && candidate.drawLayer === "BACKGROUND");
    expect(background).toMatchObject({ objectType: "Texture", rect: xmlButton.rect, colorTexture: { r: 0, g: 0, b: 0, a: 0.5 } });
  });

  it("builds layers and child frames before OnLoad, which runs children first with parentKey and parentArray set", async () => {
    const session = await preview("Frames.xml", {
      "Frames.xml": `<Ui>
        <Frame name="Parent" parent="UIParent">
          <Layers>
            <Layer>
              <Texture parentKey="Icon"/>
              <Texture parentArray="Dots"/>
              <Texture parentArray="Dots"/>
            </Layer>
          </Layers>
          <Frames>
            <Frame parentKey="Child">
              <Frames>
                <Frame parentKey="Grand">
                  <Scripts><OnLoad>print("grand")</OnLoad></Scripts>
                </Frame>
              </Frames>
              <Scripts><OnLoad>print("child", self:GetParent():GetName(), self.Grand ~= nil)</OnLoad></Scripts>
            </Frame>
          </Frames>
          <Scripts>
            <OnLoad>print("parent", self.Icon:GetObjectType(), #self.Dots, self.Child.Grand:GetParent() == self.Child)</OnLoad>
          </Scripts>
        </Frame>
      </Ui>`,
    });
    expect(session.result().errors).toEqual([]);
    expect(session.printed).toEqual(["grand", "child Parent true", "parent Texture 2 true"]);
  });

  it("applies several templates in order, with mixins callable and KeyValues typed", async () => {
    const session = await preview("Mixins.lua\nMixins.xml", {
      "Mixins.lua": [
        "BaseMixin = {}",
        "function BaseMixin:Describe() return 'base' end",
        "function BaseMixin:Base() return self.kind end",
        "ExtraMixin = {}",
        "function ExtraMixin:Describe() return 'extra' end",
        "MyGlobalValue = { tag = 'g' }",
      ].join("\n"),
      "Mixins.xml": `<Ui>
        <Frame name="BaseTemplate" mixin="BaseMixin" alpha="0.5" virtual="true">
          <KeyValues><KeyValue key="kind" value="base"/></KeyValues>
        </Frame>
        <Frame name="ExtraTemplate" mixin="ExtraMixin" alpha="0.8" virtual="true">
          <Size x="30" y="40"/>
          <KeyValues><KeyValue key="count" value="3" type="number"/></KeyValues>
        </Frame>
        <Frame name="Mixed" parent="UIParent" inherits="BaseTemplate, ExtraTemplate" id="7">
          <KeyValues>
            <KeyValue key="flag" value="true" type="boolean"/>
            <KeyValue key="ref" value="MyGlobalValue" type="global"/>
            <KeyValue key="label" value="12"/>
            <KeyValue key="1" value="first" keyType="number"/>
          </KeyValues>
          <Scripts>
            <OnLoad>print(self:Describe(), self:Base(), self.count + 1, type(self.flag), self.ref.tag, type(self.label), self[1], self:GetID(), self:GetAlpha(), self:GetSize())</OnLoad>
          </Scripts>
        </Frame>
      </Ui>`,
    });
    expect(session.result().errors).toEqual([]);
    expect(session.printed).toEqual(["extra base 4 boolean g string first 7 0.8 30 40"]);
  });

  it("runs script bodies with self and named arguments, methods, global functions, and prepend and append chains", async () => {
    const session = await preview("Scripts.lua\nScripts.xml\nAfter.lua", {
      "Scripts.lua": [
        "function Scripts_OnShow(self) print('function', self:GetName()) end",
        "ScriptMixin = {}",
        "function ScriptMixin:OnClick(button, down) print('method', button, down) end",
      ].join("\n"),
      "Scripts.xml": `<Ui>
        <Button name="ScriptBase" virtual="true">
          <Scripts>
            <OnClick>print("base click", button)</OnClick>
            <OnEnter>print("base enter", motion)</OnEnter>
          </Scripts>
        </Button>
        <Button name="ScriptFrame" parent="UIParent" inherits="ScriptBase" mixin="ScriptMixin">
          <Scripts>
            <OnLoad>self:RegisterEvent("ADDON_LOADED")</OnLoad>
            <OnClick method="OnClick" inherit="prepend"/>
            <OnEnter inherit="append">print("own enter", motion)</OnEnter>
            <OnShow function="Scripts_OnShow"/>
            <OnEvent>print("event", event, ...)</OnEvent>
          </Scripts>
        </Button>
      </Ui>`,
      "After.lua": ["ScriptFrame:GetScript('OnClick')(ScriptFrame, 'RightButton', false)", "ScriptFrame:GetScript('OnEnter')(ScriptFrame, true)"].join("\n"),
    });
    expect(session.result().errors).toEqual([]);
    expect(session.printed).toEqual([
      "function ScriptFrame",
      "base click RightButton",
      "method RightButton false",
      "own enter true",
      "base enter true",
      "event ADDON_LOADED MyAddon",
    ]);
  });

  it("substitutes $parent in names and anchors by relativeKey and by name, including forward references", async () => {
    const session = await preview("Anchors.xml", {
      "Anchors.xml": `<Ui>
        <Frame name="Outer" parent="UIParent">
          <Size x="200" y="100"/>
          <Anchors><Anchor point="BOTTOMLEFT" x="10" y="20"/></Anchors>
          <Layers>
            <Layer>
              <Texture name="$parentIcon" parentKey="Icon">
                <Size x="10" y="10"/>
                <Anchors><Anchor point="TOPRIGHT" relativeKey="$parent.Marker" relativePoint="TOPLEFT"/></Anchors>
              </Texture>
              <Texture name="$parentMarker" parentKey="Marker">
                <Size x="20" y="20"/>
                <Anchors><Anchor point="TOPRIGHT" x="-5" y="-5"/></Anchors>
              </Texture>
            </Layer>
          </Layers>
          <Frames>
            <Frame name="$parentInner">
              <Size x="5" y="5"/>
              <Anchors>
                <Anchor point="BOTTOMLEFT" relativeTo="$parentIcon" relativePoint="TOPLEFT"/>
              </Anchors>
            </Frame>
          </Frames>
        </Frame>
      </Ui>`,
    });
    expect(session.result().errors).toEqual([]);
    const { nodes } = session.result().snapshot;
    expect(node(nodes, "Outer").rect).toEqual({ left: 10, bottom: 20, width: 200, height: 100 });
    expect(node(nodes, "OuterMarker").rect).toEqual({ left: 185, bottom: 95, width: 20, height: 20 });
    expect(node(nodes, "OuterIcon").rect).toEqual({ left: 175, bottom: 105, width: 10, height: 10 });
    expect(node(nodes, "OuterInner").rect).toEqual({ left: 175, bottom: 115, width: 5, height: 5 });
  });

  it("runs script files, includes, frames and inline scripts in document order", async () => {
    const session = await preview("Main.xml", {
      "Main.xml": `<Ui>
        <Script file="First.lua"/>
        <Frame name="F1"><Scripts><OnLoad>print("F1", FirstLoaded)</OnLoad></Scripts></Frame>
        <Include file="Sub\\Second.xml"/>
        <Script>
          print("inline", F1 ~= nil, F2 ~= nil)
        </Script>
      </Ui>`,
      "First.lua": "local name, ns = ...\nFirstLoaded = true\nprint('first', name, type(ns))",
      "sub/second.xml": `<Ui><Frame name="F2"><Scripts><OnLoad>print("F2")</OnLoad></Scripts></Frame></Ui>`,
    });
    expect(session.result().errors).toEqual([]);
    expect(session.printed).toEqual(["first MyAddon table", "F1 true", "F2", "inline true true"]);
  });

  it("reports errors at the XML line, keeping the rest of the frame", async () => {
    const session = await preview("Errors.xml\nBroken.xml\nCore.lua", {
      "Errors.xml": `<Ui>
        <Frame name="Lost" inherits="NoSuchTemplate"/>
        <Frame name="Partial" parent="UIParent" drawSwipe="true" wobble="1">
          <Size x="10" y="12"/>
          <Scripts>
            <OnLoad>error("load failed")</OnLoad>
          </Scripts>
        </Frame>
      </Ui>`,
      "Broken.xml": "<Ui>\n  <Frame name=\"Half\">\n</Ui>",
      "Core.lua": "print(Lost ~= nil, Partial:GetSize())\nCreateFrame('Frame', nil, UIParent, 'MissingTemplate')",
    });
    expect(session.printed).toEqual(["true 10 12"]);
    const result = session.result();
    expect(result.errors.map(({ message, file, line, phase }) => ({ message, file, line, phase }))).toEqual([
      { message: 'MyAddon/Errors.xml:2: Couldn\'t find inherited node "NoSuchTemplate" for <Frame name="Lost">', file: "MyAddon/Errors.xml", line: 2, phase: "load" },
      { message: "MyAddon/Errors.xml:6: load failed", file: "MyAddon/Errors.xml", line: 6, phase: "load" },
      { message: "MyAddon/Broken.xml:3:1: expected </Frame>, found </Ui>", file: "MyAddon/Broken.xml", line: 3, phase: "load" },
      { message: 'MyAddon/Core.lua:2: CreateFrame(): Couldn\'t find inherited node "MissingTemplate"', file: "MyAddon/Core.lua", line: 2, phase: "load" },
    ]);
    expect(result.notModelled).toEqual([
      { what: "XML attribute wobble on <Frame>", file: "MyAddon/Errors.xml", line: 3, count: 1 },
      { what: "attribute drawSwipe", file: "MyAddon/Errors.xml", line: 3, count: 1 },
    ]);
  });

  it("reports a script method the frame does not have at the XML line, naming the method", async () => {
    const session = await preview("Methods.xml", {
      "Methods.xml": `<Ui>
        <Frame name="NoMethods" parent="UIParent">
          <Scripts>
            <OnLoad method="Missing"/>
          </Scripts>
        </Frame>
      </Ui>`,
    });
    expect(session.result().errors.map(({ message, file, line, call }) => ({ message, file, line, call }))).toEqual([
      { message: "MyAddon/Methods.xml:4: attempt to call method 'Missing' (a nil value)", file: "MyAddon/Methods.xml", line: 4, call: "Missing" },
    ]);
  });

  it("applies the templates of a CreateFrame list that exist and records the ones that do not", async () => {
    const session = await preview("Templates.xml\nCore.lua", {
      "Templates.xml": `<Ui><Frame name="SizedTemplate" virtual="true"><Size x="30" y="40"/></Frame></Ui>`,
      "Core.lua": "local f = CreateFrame('Frame', 'F', UIParent, 'Missing, SizedTemplate')\nprint(f:GetSize())",
    });
    expect(session.printed).toEqual(["30 40"]);
    expect(session.result().errors.map(({ message, line }) => ({ message, line }))).toEqual([
      { message: 'MyAddon/Core.lua:1: CreateFrame(): Couldn\'t find inherited node "Missing"', line: 1 },
    ]);
  });

  it("collapses identical not-modelled entries and counts them", async () => {
    const session = await preview("Templates.xml\nCore.lua", {
      "Templates.xml": `<Ui><Frame name="Animated" virtual="true"><Animations><AnimationGroup parentKey="Fade"/></Animations></Frame></Ui>`,
      "Core.lua": "for i = 1, 3 do CreateFrame('Frame', nil, UIParent, 'Animated') end",
    });
    expect(session.result().errors).toEqual([]);
    expect(session.result().notModelled).toEqual([{ what: "animation playback", file: "MyAddon/Templates.xml", line: 1, count: 3 }]);
  });

  it("records an unknown widget type in XML as not modelled", async () => {
    const session = await preview("Widgets.xml", { "Widgets.xml": `<Ui>\n<Model name="M" parent="UIParent"/>\n</Ui>` });
    expect(session.result().errors).toEqual([]);
    expect(session.result().notModelled).toEqual([{ what: "frame type Model", file: "MyAddon/Widgets.xml", line: 2, count: 1 }]);
  });

  it("sets defaultValue inside the minValue and maxValue range", async () => {
    const session = await preview("Values.xml\nCore.lua", {
      "Values.xml": `<Ui>
        <Slider name="ValueSlider" parent="UIParent" minValue="0" maxValue="10" defaultValue="5"/>
        <StatusBar name="ValueBar" parent="UIParent" minValue="0" maxValue="100" defaultValue="50"/>
      </Ui>`,
      "Core.lua": "print(ValueSlider:GetValue(), ValueBar:GetValue())",
    });
    expect(session.result().errors).toEqual([]);
    expect(session.printed).toEqual(["5 50"]);
  });

  it("puts a button's text into its own or its template's ButtonText", async () => {
    const session = await preview("Text.xml\nCore.lua", {
      "Text.xml": `<Ui>
        <Button name="TextTemplate" virtual="true">
          <ButtonText parentKey="Label" font="Fonts\\FRIZQT__.TTF"><FontHeight val="10"/></ButtonText>
        </Button>
        <Button name="OwnText" parent="UIParent" text="Mine">
          <ButtonText parentKey="Label" font="Fonts\\FRIZQT__.TTF"><FontHeight val="10"/></ButtonText>
        </Button>
        <Button name="InheritedText" parent="UIParent" inherits="TextTemplate" text="Theirs"/>
      </Ui>`,
      "Core.lua": [
        "for _, b in ipairs({ OwnText, InheritedText }) do",
        "  print(b:GetText(), b:GetFontString() == b.Label, b.Label:GetText(), select('#', b:GetRegions()))",
        "end",
      ].join("\n"),
    });
    expect(session.result().errors).toEqual([]);
    expect(session.printed).toEqual(["Mine true Mine 1", "Theirs true Theirs 1"]);
  });

  it("lets a font string's own justification and spacing win over its font object's", async () => {
    const session = await preview("Fonts.xml\nCore.lua", {
      "Fonts.xml": `<Ui>
        <Font name="JustifiedFont" font="Fonts\\FRIZQT__.TTF" justifyH="LEFT" justifyV="TOP" spacing="2"><FontHeight val="12"/></Font>
        <Frame name="FontHolder" parent="UIParent">
          <Layers>
            <Layer level="OVERLAY">
              <FontString parentKey="Own" inherits="JustifiedFont" justifyH="RIGHT" justifyV="BOTTOM" spacing="4"/>
              <FontString parentKey="Inherited" inherits="JustifiedFont"/>
            </Layer>
          </Layers>
        </Frame>
      </Ui>`,
      "Core.lua": [
        "for _, key in ipairs({ 'Own', 'Inherited' }) do",
        "  local fs = FontHolder[key]",
        "  print(key, fs:GetJustifyH(), fs:GetJustifyV(), fs:GetSpacing())",
        "end",
      ].join("\n"),
    });
    expect(session.result().errors).toEqual([]);
    expect(session.printed).toEqual(["Own RIGHT BOTTOM 4", "Inherited LEFT TOP 2"]);
  });

  it("places problems of a CreateFrame template at the full name of a calling file whose chunk name Lua shortens", async () => {
    const path = "Libraries/SomeVendoredLibrary/WithAVeryLongFolderName/AndMore/Core.lua";
    const session = await preview(`Templates.xml\n${path}`, {
      "Templates.xml": `<Ui><Frame name="OddTemplate" virtual="true" drawSwipe="true"/></Ui>`,
      [path]: "\nCreateFrame('Frame', nil, UIParent, 'OddTemplate')",
    });
    expect(session.result().notModelled).toEqual([{ what: "attribute drawSwipe", file: `MyAddon/${path}`, line: 2, count: 1 }]);
  });
});
