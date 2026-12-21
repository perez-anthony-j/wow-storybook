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

function run(lines: readonly string[], toc = "## Interface: 16001\nCore.lua") {
  return startPreview({
    lua,
    files: memoryFiles({ "MyAddon/MyAddon.toc": toc, "MyAddon/Core.lua": lines.join("\n") }),
    measurer: fakeTextMeasurer,
    addon: "MyAddon",
    story: null,
  });
}

const BUTTON = [
  "local b = CreateFrame('Button', 'B', UIParent)",
  "b:SetSize(100, 100)",
  "b:SetPoint('BOTTOMLEFT', UIParent, 'BOTTOMLEFT', 100, 100)",
  "b:RegisterForClicks('AnyUp')",
];

describe("GetCursorPosition", () => {
  it("is the screen centre before any pointer input and then the pointer, times UIParent's effective scale", async () => {
    const session = await run(["print(GetCursorPosition())", "UIParent:SetScale(0.5)", "print(GetCursorPosition())"]);
    const { width, height } = session.frames.screen;
    expect(session.printed[0]).toBe(`${width / 2} ${height / 2}`);
    expect(session.printed[1]).toBe(`${width / 4} ${height / 4}`);
    session.frames.input.pointerMove(300, 200);
    expect(lua.run("return GetCursorPosition()", "=cursor").values).toEqual([150, 100]);
    lua.run("UIParent:SetScale(1)", "=scale");
    expect(lua.run("return GetCursorPosition()", "=cursor").values).toEqual([300, 200]);
  });
});

describe("IsMouseButtonDown", () => {
  it("reports the buttons held by the pointer, any button when none is named", async () => {
    const session = await run(BUTTON);
    const { input } = session.frames;
    const held = (...args: string[]) => lua.run(`return IsMouseButtonDown(${args.join(", ")})`, "=held").values[0];
    expect([held(), held("'LeftButton'")]).toEqual([false, false]);
    input.pointerDown(150, 150, "LeftButton");
    expect([held(), held("'LeftButton'"), held("'leftbutton'"), held("'RightButton'")]).toEqual([true, true, true, false]);
    input.pointerDown(150, 150, "RightButton");
    expect(held("'RightButton'")).toBe(true);
    input.pointerUp(150, 150, "LeftButton");
    expect([held("'LeftButton'"), held("'RightButton'"), held()]).toEqual([false, true, true]);
    input.pointerUp(150, 150, "RightButton");
    expect(held()).toBe(false);
  });
});

describe("GetMouseFoci", () => {
  it("is a table holding the hovered frame, empty when no frame is hovered", async () => {
    const session = await run(BUTTON);
    const { input } = session.frames;
    const foci = () => lua.run("local foci = GetMouseFoci() return #foci, foci[1] == B", "=foci").values;
    expect(foci()).toEqual([0, false]);
    input.pointerMove(150, 150);
    expect(foci()).toEqual([1, true]);
    input.pointerMove(600, 600);
    expect(foci()).toEqual([0, false]);
  });
});

describe("GetCurrentKeyBoardFocus", () => {
  it("is the focused edit box, or nil", async () => {
    const session = await run(["local e = CreateFrame('EditBox', 'E', UIParent)", "e:SetAutoFocus(false)", "print(GetCurrentKeyBoardFocus())", "e:SetFocus()", "print(GetCurrentKeyBoardFocus() == e)", "e:ClearFocus()", "print(GetCurrentKeyBoardFocus())"]);
    expect(session.printed).toEqual(["nil", "true", "nil"]);
  });
});

describe("C_AddOns", () => {
  const TOC = "## Interface: 16001\n## Title: My Addon\n## Notes: Does things\n## LoadOnDemand: 1\nCore.lua";

  it("lists the previewed addon alone", async () => {
    const session = await run(
      [
        "print(C_AddOns.GetNumAddOns())",
        "print(C_AddOns.GetAddOnName(1), C_AddOns.GetAddOnName(2), C_AddOns.GetAddOnName('MyAddon'))",
        "print(C_AddOns.GetAddOnInfo(1))",
        "print(C_AddOns.GetAddOnInfo('myaddon'))",
        "print(C_AddOns.GetAddOnInfo('Other'))",
        "print(C_AddOns.GetAddOnInfo(2))",
        "print(C_AddOns.DoesAddOnExist('MyAddon'), C_AddOns.DoesAddOnExist(1), C_AddOns.DoesAddOnExist('Other'))",
        "print(C_AddOns.GetAddOnEnableState('MyAddon'), C_AddOns.GetAddOnEnableState(1, 'Someone'), C_AddOns.GetAddOnEnableState('Other'))",
        "print(C_AddOns.IsAddOnLoadOnDemand('MyAddon'), C_AddOns.IsAddOnLoadOnDemand('Other'))",
        "print(C_AddOns.IsAddOnLoaded('MyAddon'), C_AddOns.IsAddOnLoaded('Other'))",
      ],
      TOC,
    );
    expect(session.printed).toEqual([
      "1",
      "MyAddon nil MyAddon",
      "MyAddon My Addon Does things true nil INSECURE",
      "MyAddon My Addon Does things true nil INSECURE",
      "",
      "",
      "true true false",
      "2 2 0",
      "true false",
      "true false false",
    ]);
    expect(session.result().errors).toEqual([]);
  });

  it("takes the title from the folder name and the notes as empty when the TOC has none, and is not on demand", async () => {
    const session = await run(["print(C_AddOns.GetAddOnInfo('MyAddon'))", "print(C_AddOns.IsAddOnLoadOnDemand('MyAddon'))"]);
    expect(session.printed).toEqual(["MyAddon MyAddon  true nil INSECURE", "false"]);
  });
});
