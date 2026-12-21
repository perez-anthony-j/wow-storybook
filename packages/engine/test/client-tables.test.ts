import { SHIPPED_FAKES_DIRECTORY, type Atlases, type UiColor } from "@wow-storybook/contracts";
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

function preview(fake: string, core: string, tables: { globalStrings?: Record<string, string>; uiColors?: UiColor[]; atlases?: Atlases }) {
  return startPreview({
    lua,
    files: memoryFiles({ [`${SHIPPED_FAKES_DIRECTORY}/Fake.lua`]: fake, "MyAddon/MyAddon.toc": "Core.lua", "MyAddon/Core.lua": core }),
    measurer: fakeTextMeasurer,
    addon: "MyAddon",
    story: null,
    ...tables,
  });
}

describe("global strings", () => {
  it("are globals before the shipped fakes run, and leave a global the engine defines alone", async () => {
    const session = await preview("print('fake sees', HELLO_LABEL)\nGOODBYE_LABEL = 'fake'", "print(HELLO_LABEL, GOODBYE_LABEL, type(CreateFrame))", {
      globalStrings: { HELLO_LABEL: "Hello", GOODBYE_LABEL: "Goodbye", CreateFrame: "Create" },
    });
    expect(session.printed).toEqual(["fake sees Hello", "Hello fake function"]);
    expect(session.result().errors).toEqual([]);
  });
});

describe("C_UIColor.GetColors", () => {
  it("returns a new list of the UI colours, each with its tag and a colour CreateColor makes when called", async () => {
    const session = await preview(
      "function CreateColor(r, g, b, a) return { r = r, g = g, b = b, a = a, made = true } end",
      [
        "local colors = C_UIColor.GetColors()",
        "print(#colors, colors[1].baseTag, colors[1].color.r, colors[1].color.g, colors[1].color.a, colors[1].color.made, colors[2].baseTag)",
        "colors[1].baseTag = 'changed'",
        "print(C_UIColor.GetColors()[1].baseTag)",
      ].join("\n"),
      {
        uiColors: [
          { baseTag: "NORMAL_FONT_COLOR", color: { r: 1, g: 0.5, b: 0, a: 1 } },
          { baseTag: "RED_FONT_COLOR", color: { r: 1, g: 0, b: 0, a: 0.25 } },
        ],
      },
    );
    expect(session.printed).toEqual(["2 NORMAL_FONT_COLOR 1 0.5 1 true RED_FONT_COLOR", "NORMAL_FONT_COLOR"]);
    expect(session.result().errors).toEqual([]);
  });

  it("is not defined without UI colours", async () => {
    const session = await preview("", "print(C_UIColor)", {});
    expect(session.printed).toEqual(["nil"]);
  });
});

describe("atlases", () => {
  const atlases: Atlases = {
    "checkbox-minimal": {
      file: 4614134,
      sheetWidth: 64,
      sheetHeight: 32,
      left: 16,
      right: 40,
      top: 8,
      bottom: 20,
      width: 12,
      height: 6,
      rawWidth: 24,
      rawHeight: 12,
      tilesHorizontally: true,
      tilesVertically: false,
    },
  };
  const vector = "function CreateVector2D(x, y) return { x = x, y = y } end";

  it("make C_Texture.GetAtlasInfo return the client's values, nil for an unknown name, and SetAtlas draw from the sheet", async () => {
    const session = await preview(
      `${vector}\nC_Texture = { GetAtlasInfo = function() return { width = 32 } end }`,
      [
        "local info = C_Texture.GetAtlasInfo('Checkbox-Minimal')",
        "print(info.elementName, info.width, info.height, info.rawSize.x, info.rawSize.y, info.leftTexCoord, info.rightTexCoord, info.topTexCoord, info.bottomTexCoord, info.tilesHorizontally, info.tilesVertically, info.file)",
        "print(C_Texture.GetAtlasInfo('nope'))",
        "local texture = UIParent:CreateTexture()",
        "texture:SetAtlas('checkbox-minimal', true)",
        "print(texture:GetTexture(), texture:GetSize())",
      ].join("\n"),
      { atlases },
    );
    expect(session.result().errors).toEqual([]);
    expect(session.printed).toEqual(["Checkbox-Minimal 12 6 24 12 0.25 0.625 0.25 0.625 true false 4614134", "nil", "4614134 12 6"]);
  });

  it("leave the shipped fake and SetAtlas alone when absent", async () => {
    const session = await preview(
      `${vector}\nC_Texture = { GetAtlasInfo = function() return { width = 32 } end }`,
      "local texture = UIParent:CreateTexture()\ntexture:SetAtlas('checkbox-minimal', true)\nprint(C_Texture.GetAtlasInfo('x').width, texture:GetTexture(), texture:GetAtlas())",
      {},
    );
    expect(session.printed).toEqual(["32 nil checkbox-minimal"]);
  });
});
