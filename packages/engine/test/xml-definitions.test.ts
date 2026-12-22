import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import {
  parseXml,
  readUi,
  type FrameDefinition,
  type RegionDefinition,
  type UiEntry,
  type UiReadResult,
  type WidgetChild,
} from "../src/xml/index.ts";

const FILE = "Lantern/Constructs.xml";

let result: UiReadResult;

beforeAll(async () => {
  const text = await readFile(join(import.meta.dirname, "fixtures/xml/Constructs.xml"), "utf8");
  result = readUi(parseXml(FILE, text));
});

function read(text: string): UiReadResult {
  return readUi(parseXml("Inline.xml", text));
}

function named(entries: readonly UiEntry[], name: string): UiEntry {
  const entry = entries.find((candidate) => "name" in candidate && candidate.name === name);
  if (entry === undefined) throw new Error(`no entry named ${name}`);
  return entry;
}

function frame(name: string): FrameDefinition {
  const entry = named(result.ui.entries, name);
  if (entry.kind !== "frame") throw new Error(`${name} is a ${entry.kind}`);
  return entry;
}

function child(parent: FrameDefinition, parentKey: string): FrameDefinition {
  const found = parent.frames.find((candidate) => candidate.properties.parentKey === parentKey);
  if (found === undefined) throw new Error(`no child ${parentKey}`);
  return found;
}

function regions(definition: FrameDefinition): RegionDefinition[] {
  return definition.layers.flatMap((layer) => layer.regions);
}

function region(definition: FrameDefinition, key: string): RegionDefinition {
  const found = regions(definition).find((candidate) => candidate.properties.parentKey === key || candidate.properties.parentArray === key);
  if (found === undefined) throw new Error(`no region ${key}`);
  return found;
}

function widgetChild(definition: FrameDefinition, slot: string): WidgetChild {
  const found = definition.widgetChildren.get(slot);
  if (found === undefined) throw new Error(`no widget child ${slot}`);
  return found;
}

describe("readUi top level", () => {
  it("keeps script files, inline scripts and includes in document order", () => {
    expect(result.ui.entries.slice(0, 3)).toEqual([
      { kind: "scriptFile", file: "Core.lua", at: { file: FILE, line: 3 } },
      { kind: "inlineScript", source: "\n\t\tLanternLoaded = true\n\t", at: { file: FILE, line: 4 } },
      { kind: "include", file: "Sub\\More.xml", at: { file: FILE, line: 7 } },
    ]);
  });

  it("reads fonts with color, shadow and font height", () => {
    expect(named(result.ui.entries, "LanternFont")).toMatchObject({
      kind: "font",
      virtual: true,
      inherits: null,
      properties: { font: "Fonts\\FRIZQT__.TTF", height: 12, outline: "NORMAL", justifyH: "LEFT" },
      color: { kind: "rgba", r: 1, g: 0.82, b: 0, a: 1 },
      shadow: { color: { kind: "rgba", r: 0, g: 0, b: 0, a: 0.5 }, offset: { x: 1, y: -1 } },
      fontHeight: null,
      at: { file: FILE, line: 9 },
    });
    expect(named(result.ui.entries, "LanternFontLarge")).toMatchObject({ kind: "font", virtual: false, inherits: "LanternFont", properties: { height: 16 }, fontHeight: 18 });
  });

  it("reads font families member by member", () => {
    const family = named(result.ui.entries, "LanternFamily");
    if (family.kind !== "fontFamily") throw new Error(family.kind);
    expect(family.virtual).toBe(true);
    expect(family.members.map((member) => [member.alphabet, member.font.properties])).toEqual([
      ["roman", { font: "Fonts\\ARIALN.TTF", height: 10 }],
      ["korean", { font: "Fonts\\2002.TTF", height: 11 }],
    ]);
  });

  it("reads top-level region templates and animation group templates", () => {
    expect(named(result.ui.entries, "LanternGlowTemplate")).toMatchObject({
      kind: "texture",
      type: "Texture",
      virtual: true,
      properties: { atlas: "lantern-glow", useAtlasSize: true, alphaMode: "ADD" },
    });
    expect(named(result.ui.entries, "LanternLabelTemplate")).toMatchObject({ kind: "fontString", inherits: ["LanternFont"], properties: { justifyV: "TOP" } });
    const pulse = named(result.ui.entries, "LanternPulseTemplate");
    if (pulse.kind !== "animationGroup") throw new Error(pulse.kind);
    expect(pulse.virtual).toBe(true);
    expect(pulse.animations).toEqual([
      { kind: "animation", type: "Alpha", at: { file: FILE, line: 32 }, name: null, properties: { fromAlpha: 0, toAlpha: 1, duration: 0.5 }, origin: null, keyValues: [], scripts: [] },
    ]);
  });

  it("unwraps ScopedModifier and reads intrinsic frames", () => {
    expect(named(result.ui.entries, "LanternScopedTemplate")).toMatchObject({ kind: "frame", type: "Frame", virtual: true });
    expect(named(result.ui.entries, "LanternIntrinsic")).toMatchObject({ kind: "frame", type: "Button", intrinsic: true, virtual: false });
  });
});

describe("readUi frames", () => {
  it("reads typed frame attributes and keeps the rest verbatim", () => {
    const lantern = frame("LanternFrame");
    expect(lantern).toMatchObject({
      kind: "frame",
      type: "Frame",
      name: "LanternFrame",
      virtual: false,
      intrinsic: false,
      inherits: ["LanternBaseTemplate", "LanternExtraTemplate"],
      mixins: ["LanternMixin", "LanternExtraMixin", "LanternLateMixin"],
      secureMixins: ["LanternSecureMixin"],
      at: { file: FILE, line: 39 },
    });
    expect(lantern.properties).toEqual({
      parent: "UIParent",
      parentKey: "Lantern",
      hidden: true,
      enableMouse: true,
      frameStrata: "DIALOG",
      frameLevel: 5,
      setAllPoints: false,
      alpha: 0.75,
      scale: 1.5,
      id: 3,
      toplevel: true,
    });
    expect([...lantern.extraAttributes]).toEqual([["customFlag", "yes"]]);
  });

  it("reads Size and Anchor in both the attribute and the nested form", () => {
    const lantern = frame("LanternFrame");
    expect(lantern.size).toEqual({ x: 200, y: 100 });
    expect(region(lantern, "Corners").size).toEqual({ x: 16, y: 8 });
    expect(child(lantern, "Close").size).toEqual({ x: 24, y: null });
    expect(lantern.anchors).toEqual([
      { point: "TOPLEFT", relativeTo: "UIParent", relativeKey: null, relativePoint: "TOPLEFT", x: 10, y: -20, at: { file: FILE, line: 42 } },
      { point: "BOTTOMRIGHT", relativeTo: null, relativeKey: "$parent.Other", relativePoint: null, x: -5, y: 6, at: { file: FILE, line: 43 } },
      { point: "CENTER", relativeTo: null, relativeKey: null, relativePoint: null, x: 1, y: 2, at: { file: FILE, line: 48 } },
    ]);
  });

  it("reads key values and attributes uninterpreted", () => {
    const lantern = frame("LanternFrame");
    expect(lantern.keyValues.map(({ at: _at, ...keyValue }) => keyValue)).toEqual([
      { key: "title", value: "Lantern", type: null, keyType: null },
      { key: "count", value: "3", type: "number", keyType: null },
      { key: "1", value: "first", type: "string", keyType: "number" },
    ]);
    expect(lantern.frameAttributes.map(({ at: _at, ...attribute }) => attribute)).toEqual([
      { name: "type", value: "macro", type: null },
      { name: "clicks", value: "2", type: "number" },
    ]);
  });

  it("reads layers with level, sub-level and every region type", () => {
    const lantern = frame("LanternFrame");
    expect(lantern.layers.map((layer) => [layer.level, layer.subLevel, layer.regions.map((entry) => entry.type)])).toEqual([
      ["BACKGROUND", -2, ["Texture", "Texture"]],
      ["ARTWORK", 0, ["FontString", "Line", "MaskTexture"]],
    ]);
    expect(region(lantern, "Bg")).toMatchObject({
      kind: "texture",
      properties: { parentKey: "Bg", file: "Interface\\Buttons\\WHITE8X8", horizTile: true },
      color: { kind: "rgba", r: 0.1, g: 0.2, b: 0.3, a: 0.9 },
      texCoords: { kind: "rect", left: 0.1, right: 0.9, top: 0.2, bottom: 0.8 },
    });
    expect(region(lantern, "Corners")).toMatchObject({
      inherits: ["LanternGlowTemplate"],
      texCoords: { kind: "corners", values: [0, 0, 0, 1, 1, 0, 1, 1] },
      gradient: { orientation: "VERTICAL", min: { kind: "rgba", r: 0, g: 0, b: 0, a: 1 }, max: { kind: "named", name: "WHITE_FONT_COLOR" } },
    });
    expect(region(lantern, "Title")).toMatchObject({
      kind: "fontString",
      name: "$parentTitle",
      inherits: ["LanternFont"],
      properties: { text: "Lantern & Co.", justifyH: "CENTER", maxLines: 2, wordwrap: false },
      color: { kind: "named", name: "NORMAL_FONT_COLOR" },
      shadow: { color: null, offset: { x: 2, y: -2 } },
      fontHeight: 14,
      fontObject: null,
    });
    expect(region(lantern, "Divider")).toMatchObject({ type: "Line", properties: { thickness: 2 } });
    expect(region(lantern, "Mask")).toMatchObject({ type: "MaskTexture", maskedTextures: ["Bg"] });
  });

  it("reads child frames of every widget type, keeping unknown types by name", () => {
    expect(frame("LanternFrame").frames.map((entry) => entry.type)).toEqual([
      "Button",
      "CheckButton",
      "EditBox",
      "ScrollFrame",
      "Slider",
      "StatusBar",
      "GameTooltip",
      "LanternWidget",
    ]);
  });

  it("reads widget children by element name", () => {
    const lantern = frame("LanternFrame");
    const close = child(lantern, "Close");
    expect(close.properties).toMatchObject({ text: "CLOSE", registerForClicks: "AnyUp" });
    expect([...close.widgetChildren.keys()]).toEqual([
      "NormalTexture",
      "PushedTexture",
      "HighlightTexture",
      "ButtonText",
      "NormalFont",
      "PushedTextOffset",
      "HitRectInsets",
    ]);
    expect(widgetChild(close, "NormalTexture")).toMatchObject({ kind: "texture", definition: { type: "Texture", properties: { atlas: "close-normal" } } });
    expect(widgetChild(close, "HighlightTexture")).toMatchObject({ kind: "texture", definition: { properties: { atlas: "close-hover", alphaMode: "ADD" } } });
    expect(widgetChild(close, "ButtonText")).toMatchObject({ kind: "fontString", definition: { type: "FontString", properties: { parentKey: "Label", text: "X" } } });
    expect(widgetChild(close, "NormalFont")).toMatchObject({ kind: "font", style: "LanternFont" });
    expect(widgetChild(close, "PushedTextOffset")).toEqual({ kind: "offset", offset: { x: 1, y: -1 } });
    expect(widgetChild(close, "HitRectInsets")).toEqual({ kind: "insets", insets: { left: 1, right: 2, top: 3, bottom: 4 } });
    expect(widgetChild(child(lantern, "Toggle"), "CheckedTexture")).toMatchObject({ kind: "texture", definition: { properties: { atlas: "check" } } });
    const input = child(lantern, "Input");
    expect(input.properties).toMatchObject({ autoFocus: false, letters: 20, multiLine: true });
    expect(widgetChild(input, "FontString")).toMatchObject({ kind: "fontString", definition: { inherits: ["LanternFont"] } });
    expect(widgetChild(input, "TextInsets")).toEqual({ kind: "insets", insets: { left: 5, right: 5, top: 0, bottom: 0 } });
    expect(widgetChild(child(lantern, "Scroll"), "ScrollChild")).toMatchObject({ kind: "frame", definition: { properties: { parentKey: "Content" }, size: { x: 10, y: 10 } } });
    const volume = child(lantern, "Volume");
    expect(volume.properties).toMatchObject({ orientation: "HORIZONTAL", minValue: 0, maxValue: 100, valueStep: 5 });
    expect(widgetChild(volume, "ThumbTexture")).toMatchObject({ kind: "texture", definition: { properties: { atlas: "slider-thumb" } } });
    const progress = child(lantern, "Progress");
    expect(progress.properties).toMatchObject({ defaultValue: 0.5, drawLayer: "BORDER" });
    expect(widgetChild(progress, "BarTexture")).toMatchObject({ kind: "texture", definition: { properties: { file: "Interface\\TargetingFrame\\UI-StatusBar" } } });
    expect(widgetChild(progress, "BarColor")).toEqual({ kind: "color", color: { kind: "rgba", r: 0, g: 1, b: 0, a: 1 } });
  });

  it("reads script handlers with bodies, methods, functions and inherit modes", () => {
    const lantern = frame("LanternFrame");
    expect(lantern.scripts).toEqual([
      { handler: "OnLoad", inherit: null, intrinsicOrder: null, actions: [{ kind: "method", name: "OnLoad", at: { file: FILE, line: 143 } }], at: { file: FILE, line: 143 } },
      {
        handler: "OnShow",
        inherit: "prepend",
        intrinsicOrder: null,
        actions: [{ kind: "body", source: "\n\t\t\t\tself.shown = (self.shown or 0) + 1\n\t\t\t", at: { file: FILE, line: 144 } }],
        at: { file: FILE, line: 144 },
      },
      { handler: "OnHide", inherit: "append", intrinsicOrder: null, actions: [{ kind: "function", name: "LanternFrame_OnHide", at: { file: FILE, line: 147 } }], at: { file: FILE, line: 147 } },
      {
        handler: "OnEvent",
        inherit: null,
        intrinsicOrder: null,
        actions: [{ kind: "body", source: 'if event == "A" and 1 < 2 then print("<a>") end', at: { file: FILE, line: 148 } }],
        at: { file: FILE, line: 148 },
      },
    ]);
    expect(child(lantern, "Close").scripts[0]?.actions).toEqual([{ kind: "function", name: "LanternClose_OnClick", at: { file: FILE, line: 113 } }]);
  });

  it("reads animation groups and keeps unknown children as elements", () => {
    const lantern = frame("LanternFrame");
    expect(lantern.animations.map((group) => [group.inherits, group.properties])).toEqual([[["LanternPulseTemplate"], { parentKey: "Pulse", looping: "REPEAT" }]]);
    expect(lantern.extraChildren.map((extra) => extra.name)).toEqual(["ResizeBounds"]);
  });
});

describe("readUi reports", () => {
  it("lists every element and attribute it does not model", () => {
    expect(result.problems).toEqual([]);
    expect(result.unrecognised.map(({ element, attribute, line }) => [element, attribute, line])).toEqual([
      ["ScopedModifier", "forbidden", 35],
      ["Frame", "customFlag", 39],
      ["CheckButton", "checked", 116],
      ["ResizeBounds", null, 153],
    ]);
  });

  it("reports values of the wrong type, missing required attributes and a non-Ui root", () => {
    const { problems } = read(`<Ui>
      <Frame name="A" hidden="maybe" alpha="half">
        <Anchors><Anchor x="1"/></Anchors>
        <KeyValues><KeyValue key="k"/></KeyValues>
        <Scripts><OnLoad inherit="sideways"/></Scripts>
        <Size x="wide"/>
      </Frame>
      <Include/>
    </Ui>`);
    expect(problems.map((problem) => problem.message)).toEqual([
      'Inline.xml:2: Invalid value "maybe" for attribute hidden of <Frame>',
      'Inline.xml:2: Invalid value "half" for attribute alpha of <Frame>',
      "Inline.xml:3: <Anchor> without a point attribute",
      "Inline.xml:4: <KeyValue> needs both key and value attributes",
      'Inline.xml:5: Invalid value "sideways" for attribute inherit of <OnLoad>',
      'Inline.xml:6: Invalid value "wide" for attribute x of <Size>',
      "Inline.xml:8: <Include> without a file attribute",
    ]);
    expect(read(`<Bindings/>`).problems).toEqual([{ message: "Inline.xml:1: Expected a <Ui> root element, found <Bindings>", file: "Inline.xml", line: 1 }]);
  });

  it("accepts 1 and 0 as booleans", () => {
    const entry = read(`<Ui><Frame name="A" hidden="1" movable="0"/></Ui>`).ui.entries[0];
    expect(entry).toMatchObject({ kind: "frame", properties: { hidden: true, movable: false } });
  });
});
