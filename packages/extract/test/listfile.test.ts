import { describe, expect, it } from "vitest";
import { isFont, isInterfaceCode, isTexture, normalizeGamePath, parseListfile } from "../src/listfile.ts";

describe("parseListfile", () => {
  it("maps file data ids to paths and skips malformed lines", () => {
    const names = parseListfile("21;interface/a.lua\r\nnot a line\n803927;fonts/x.ttf\n");
    expect(names.get(21)).toBe("interface/a.lua");
    expect(names.get(803927)).toBe("fonts/x.ttf");
    expect(names.size).toBe(2);
  });

  it.each([
    "interface/addons/blizzard_x/../../../../escape.lua",
    "../escape.lua",
    "interface/./a.lua",
    "/etc/escape.lua",
    "c:/escape.lua",
    "interface\\..\\..\\escape.lua",
    "fonts/..",
  ])("drops %s, which would resolve outside the output directory", (name) => {
    expect(parseListfile(`7;${name}\n8;interface/a.lua\n`)).toEqual(new Map([[8, "interface/a.lua"]]));
  });
});

describe("isInterfaceCode", () => {
  it.each([
    "interface/addons/blizzard_achievementui/blizzard_achievementui.lua",
    "interface/addons/blizzard_achievementui/blizzard_achievementui.xml",
    "interface/addons/blizzard_achievementui/blizzard_achievementui.toc",
    "interface/framexml/uiparent.lua",
    "interface/sharedxml/mixin.lua",
    "interface/gluexml/glueparent.xml",
  ])("accepts %s", (path) => {
    expect(isInterfaceCode(path)).toBe(true);
  });

  it.each([
    "interface/addons/blizzard_achievementui/art.blp",
    "interface/addons/someaddon/main.lua",
    "interface/icons/inv_misc.lua",
    "world/maps/azeroth/azeroth.xml",
  ])("rejects %s", (path) => {
    expect(isInterfaceCode(path)).toBe(false);
  });
});

describe("isFont and isTexture", () => {
  it("matches font files directly under fonts/", () => {
    expect(isFont("fonts/frizqt__.ttf")).toBe(true);
    expect(isFont("fonts/sub/x.ttf")).toBe(false);
    expect(isFont("fonts/615958.slug")).toBe(false);
  });

  it("matches blp files", () => {
    expect(isTexture("interface/icons/inv_misc_questionmark.blp")).toBe(true);
    expect(isTexture("interface/icons/a.png")).toBe(false);
  });
});

describe("normalizeGamePath", () => {
  it("lowercases and converts backslashes", () => {
    expect(normalizeGamePath("Interface\\Icons\\INV_Misc.blp")).toBe("interface/icons/inv_misc.blp");
  });
});
