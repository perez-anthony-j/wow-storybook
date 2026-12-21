import type { FrameNode, LuaErrorRecord } from "@wow-storybook/contracts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createLuaRuntime, fakeTextMeasurer, startPreview, type WowLuaRuntime } from "../src/index.ts";
import { fixtureAddon, memoryFiles } from "./fixtures/files.ts";

let lua: WowLuaRuntime;

beforeEach(async () => {
  lua = await createLuaRuntime();
});

afterEach(() => {
  lua.close();
});

function preview(files: Record<string, string>, addon = "MyAddon", story: string | null = null) {
  return startPreview({ lua, files: memoryFiles(files), measurer: fakeTextMeasurer, addon, story });
}

function named(nodes: readonly FrameNode[], name: string): FrameNode | undefined {
  return nodes.find((node) => node.name === name);
}

describe("TOC", () => {
  it("runs the listed files in order with the addon name and one shared namespace table", async () => {
    const session = await preview({
      "MyAddon/MyAddon.toc": "## Interface: 16001\r\n## Title: My Addon\r\n# a comment\r\n\r\nCore.lua\r\nSub\\Second.lua\r\n",
      "MyAddon/Core.lua": "local name, ns = ...\nns.seen = { name }\nprint('core', name, select('#', ...))",
      "MyAddon/sub/second.lua": "local name, ns = ...\nns.seen[#ns.seen + 1] = 'second'\nprint('second', #ns.seen, ns.seen[1])",
    });
    expect(session.printed).toEqual(["core MyAddon 2", "second 2 MyAddon"]);
    expect(session.result().errors).toEqual([]);
  });

  it("prefers a _Forever TOC over _Mainline over the plain one", async () => {
    const files = {
      "MyAddon/MyAddon.toc": "Plain.lua",
      "MyAddon/MyAddon_Mainline.toc": "Mainline.lua",
      "MyAddon/MyAddon_Forever.toc": "Forever.lua",
      "MyAddon/Plain.lua": "print('plain')",
      "MyAddon/Mainline.lua": "print('mainline')",
      "MyAddon/Forever.lua": "print('forever')",
    };
    expect((await preview(files)).printed).toEqual(["forever"]);
    const { "MyAddon/MyAddon_Forever.toc": _forever, ...withoutForever } = files;
    expect((await preview(withoutForever)).printed).toEqual(["mainline"]);
  });

  it("prefers a _Camelot TOC over _Mainline and the plain one, and a _Forever TOC over _Camelot", async () => {
    const files = {
      "MyAddon/MyAddon.toc": "Plain.lua",
      "MyAddon/MyAddon_Mainline.toc": "Mainline.lua",
      "MyAddon/MyAddon_Camelot.toc": "Camelot.lua",
      "MyAddon/MyAddon_Forever.toc": "Forever.lua",
      "MyAddon/Plain.lua": "print('plain')",
      "MyAddon/Mainline.lua": "print('mainline')",
      "MyAddon/Camelot.lua": "print('camelot')",
      "MyAddon/Forever.lua": "print('forever')",
    };
    expect((await preview(files)).printed).toEqual(["forever"]);
    const { "MyAddon/MyAddon_Forever.toc": _forever, ...withoutForever } = files;
    expect((await preview(withoutForever)).printed).toEqual(["camelot"]);
  });

  it("throws when the addon has no TOC", async () => {
    await expect(preview({ "MyAddon/Core.lua": "" })).rejects.toThrow('No TOC file for addon "MyAddon" under MyAddon/');
  });

  it("keeps loading after a file errors", async () => {
    const result = (
      await preview({
        "MyAddon/MyAddon.toc": "First.lua\nSecond.lua",
        "MyAddon/First.lua": "local x = 1\nerror('first failed')",
        "MyAddon/Second.lua": "SecondLoaded = true\nCreateFrame('Frame', 'SecondFrame')",
      })
    ).result();
    expect(result.errors).toEqual([
      {
        message: "MyAddon/First.lua:2: first failed",
        file: "MyAddon/First.lua",
        line: 2,
        call: null,
        stack: expect.stringContaining("MyAddon/First.lua:2: in main chunk"),
        phase: "load",
      },
    ]);
    expect(named(result.snapshot.nodes, "SecondFrame")).toBeDefined();
  });

  it("loads XML files in TOC order between the Lua files around them", async () => {
    const session = await preview({
      "MyAddon/MyAddon.toc": "Before.lua\nFrames.xml\nAfter.lua\nMissing.xml",
      "MyAddon/Before.lua": "print('before')",
      "MyAddon/Frames.xml": "<Ui><Script>print('xml')</Script></Ui>",
      "MyAddon/After.lua": "print('after')",
    });
    expect(session.printed).toEqual(["before", "xml", "after"]);
    expect(session.result().errors).toEqual([
      { message: "Couldn't open MyAddon/Missing.xml", file: "MyAddon/Missing.xml", line: null, call: null, stack: null, phase: "load" },
    ]);
  });

  it("reports a listed file that does not exist", async () => {
    const result = (await preview({ "MyAddon/MyAddon.toc": "Missing.lua" })).result();
    expect(result.errors).toEqual([
      { message: "Couldn't open MyAddon/Missing.lua", file: "MyAddon/Missing.lua", line: null, call: null, stack: null, phase: "load" },
    ]);
  });
});

describe("TOC load conditions", () => {
  const toc = (...lines: string[]) => lines.join("\n");
  const files = (tocText: string) => ({
    "MyAddon/MyAddon.toc": tocText,
    ...Object.fromEntries(["Always", "Camelot", "Standard", "Classic", "Mainline", "Locale", "German", "Both"].map((name) => [`MyAddon/${name}.lua`, `print('${name}')`])),
  });

  it("loads a file whose game type condition names this client's type and skips one that names another", async () => {
    const session = await preview(
      files(toc("Always.lua", "Camelot.lua [AllowLoadGameType camelot]", "Standard.lua [AllowLoadGameType standard]", "Classic.lua [AllowLoadGameType classic, standard]", "Mainline.lua [AllowLoadGameType mainline]")),
    );
    expect(session.printed).toEqual(["Always", "Camelot", "Mainline"]);
    expect(session.result().errors).toEqual([]);
  });

  it("honours ExcludeLoadGameType and several groups on one line", async () => {
    const session = await preview(
      files(
        toc(
          "Always.lua [ExcludeLoadGameType standard, classic]",
          "Camelot.lua [ExcludeLoadGameType camelot]",
          "Standard.lua [AllowLoadGameType camelot][ExcludeLoadGameType classic, standard]",
          "Classic.lua [AllowLoadGameType camelot] [ExcludeLoadGameType mainline]",
          "Both.lua [AllowLoadGameType camelot, standard]\t[AllowLoadTextLocale enUS]",
        ),
      ),
    );
    expect(session.printed).toEqual(["Always", "Standard", "Both"]);
  });

  it("loads a file by text locale", async () => {
    const session = await preview(
      files(toc("Locale.lua [AllowLoadTextLocale enUS, enGB]", "German.lua [AllowLoadTextLocale deDE]", "Both.lua [AllowLoadTextLocale zhTW, zhCN, enUS]", "Always.lua [ExcludeLoadTextLocale enUS]")),
    );
    expect(session.printed).toEqual(["Locale", "Both"]);
  });

  it("compares condition names and values without regard to case and strips the condition from the file name", async () => {
    const session = await preview(files(toc("Camelot.lua [allowloadgametype CAMELOT]", "Sub\\Missing.lua [AllowLoadGameType camelot]")));
    expect(session.printed).toEqual(["Camelot"]);
    expect(session.result().errors).toEqual([
      { message: "Couldn't open MyAddon/Sub/Missing.lua", file: "MyAddon/Sub/Missing.lua", line: null, call: null, stack: null, phase: "load" },
    ]);
  });

  it("skips a file with an unknown condition and records a load problem naming it", async () => {
    const session = await preview(files(toc("Always.lua", "Camelot.lua [AllowLoadEnvironment Global]", "Locale.lua [AllowLoadGameType camelot][Frobnicate yes]")));
    expect(session.printed).toEqual(["Always"]);
    expect(session.result().errors).toEqual([
      {
        message: "MyAddon/MyAddon.toc:2: Unknown TOC load condition [AllowLoadEnvironment] on Camelot.lua",
        file: "MyAddon/MyAddon.toc",
        line: 2,
        call: null,
        stack: null,
        phase: "load",
      },
      {
        message: "MyAddon/MyAddon.toc:3: Unknown TOC load condition [Frobnicate] on Locale.lua",
        file: "MyAddon/MyAddon.toc",
        line: 3,
        call: null,
        stack: null,
        phase: "load",
      },
    ]);
  });

  it("does not take a bracket inside a file name for a condition", async () => {
    const session = await preview({ "MyAddon/MyAddon.toc": "[Odd]Name.lua", "MyAddon/[Odd]Name.lua": "print('odd')" });
    expect(session.printed).toEqual(["odd"]);
  });
});

describe("byte-order marks", () => {
  it("are removed from Lua, XML and TOC files before they run or parse", async () => {
    const session = await preview({
      "MyAddon/MyAddon.toc": "\uFEFF## Title: Marked\nCore.lua\nFrames.xml",
      "MyAddon/Core.lua": "\uFEFFprint('core', GetAddOnMetadata('MyAddon', 'Title'))",
      "MyAddon/Frames.xml": "\uFEFF<Ui><Script file=\"Inner.lua\"/></Ui>",
      "MyAddon/Inner.lua": "\uFEFFprint('inner')",
    });
    expect(session.printed).toEqual(["core Marked", "inner"]);
    expect(session.result().errors).toEqual([]);
  });

  it("are removed from shipped fakes, addon fakes and the story", async () => {
    const session = await preview(
      {
        "MyAddon/MyAddon.toc": "Core.lua",
        "MyAddon/Core.lua": "print('core', Marker)",
        "MyAddon/stories/fakes/mark.lua": "\uFEFFMarker = 'fake'",
        "MyAddon/stories/run.story.lua": "\uFEFFprint('story')",
      },
      "MyAddon",
      "run",
    );
    expect(session.printed).toEqual(["core fake", "story"]);
    expect(session.result().errors).toEqual([]);
  });
});

describe("AE1: an error partway through building a window", () => {
  it("leaves the frames created before SetHeight(nil) and records file, line and call", async () => {
    const result = (await preview(await fixtureAddon("WindowAddon"), "WindowAddon")).result();
    const window = named(result.snapshot.nodes, "WindowAddonFrame");
    expect(window?.rect).toEqual({ left: 532.665, bottom: 284, width: 300, height: 200 });
    expect(named(result.snapshot.nodes, "WindowAddonTitle")?.text).toBe("Window");
    expect(named(result.snapshot.nodes, "WindowAddonBody")?.parentId).toBe(window?.id);
    expect(named(result.snapshot.nodes, "WindowAddonFooter")).toBeUndefined();
    expect(result.errors).toEqual<LuaErrorRecord[]>([
      {
        message: "WindowAddon/Window.lua:13: Usage: WindowAddonBody:SetHeight(height)",
        file: "WindowAddon/Window.lua",
        line: 13,
        call: "SetHeight",
        stack: expect.stringContaining("WindowAddon/Window.lua:19: in main chunk"),
        phase: "load",
      },
    ]);
  });
});

describe("AE2: an unimplemented C_ API member", () => {
  it("names the missing member, and a fake for it makes the next run clean", async () => {
    const files = { ...(await fixtureAddon("ItemAddon")), "__fakes__/item.lua": "C_Item = {}" };
    const failing = (await preview(files, "ItemAddon")).result();
    expect(failing.errors).toEqual([
      {
        message: "ItemAddon/Item.lua:6: attempt to call field 'GetItemInfo' (a nil value)",
        file: "ItemAddon/Item.lua",
        line: 6,
        call: "C_Item.GetItemInfo",
        stack: expect.stringContaining("ItemAddon/Item.lua:6"),
        phase: "event",
      },
    ]);

    lua.close();
    lua = await createLuaRuntime();
    const fake = "function C_Item.GetItemInfo(itemID)\n  return 'Hearthstone'\nend";
    const passing = (await preview({ ...files, "ItemAddon/stories/fakes/item.lua": fake }, "ItemAddon")).result();
    expect(passing.errors).toEqual([]);
    expect(named(passing.snapshot.nodes, "ItemAddonLabel")?.text).toBe("Hearthstone");
  });

  it("names the namespace when the namespace itself is missing", async () => {
    const result = (await preview(await fixtureAddon("ItemAddon"), "ItemAddon")).result();
    expect(result.errors).toMatchObject([{ message: "ItemAddon/Item.lua:6: attempt to index global 'C_Item' (a nil value)", call: "C_Item" }]);
  });

  it("names a missing global function and a missing widget method", async () => {
    const result = (
      await preview({
        "MyAddon/MyAddon.toc": "Core.lua",
        "MyAddon/Core.lua": "local f = CreateFrame('Frame')\n\nGetItemInfo(6948)",
        "MyAddon/stories/fakes/x.lua": "CreateFrame('Frame'):SetBackdrop({})",
      })
    ).result();
    expect(result.errors.map(({ message, call }) => ({ message, call }))).toEqual([
      { message: "MyAddon/stories/fakes/x.lua:1: attempt to call method 'SetBackdrop' (a nil value)", call: "SetBackdrop" },
      { message: "MyAddon/Core.lua:3: attempt to call global 'GetItemInfo' (a nil value)", call: "GetItemInfo" },
    ]);
  });
});

describe("login sequence and saved variables", () => {
  it("fires ADDON_LOADED, PLAYER_LOGIN and PLAYER_ENTERING_WORLD with saved variables seeded by a fake", async () => {
    const session = await preview({
      "MyAddon/MyAddon.toc": "## SavedVariables: MyAddonDB, MyAddonGlobal\n## SavedVariablesPerCharacter: MyAddonChar\nCore.lua",
      "MyAddon/stories/fakes/db.lua": "Preview.SetSavedVariable('MyAddonDB', { scale = 2 })\nPreview.SetSavedVariable('MyAddonChar', 'char')",
      "MyAddon/Core.lua": [
        "MyAddonDB = { scale = 1 }",
        "print('file', MyAddonDB.scale, MyAddonChar)",
        "local f = CreateFrame('Frame')",
        "f:RegisterEvent('ADDON_LOADED')",
        "f:RegisterEvent('PLAYER_LOGIN')",
        "f:RegisterEvent('PLAYER_ENTERING_WORLD')",
        "f:SetScript('OnEvent', function(self, event, ...)",
        "  print(event, '[' .. strjoin(',', tostringall(...)) .. ']', MyAddonDB.scale, MyAddonChar, MyAddonGlobal)",
        "end)",
      ].join("\n"),
    });
    expect(session.printed).toEqual([
      "file 1 nil",
      "ADDON_LOADED [MyAddon] 2 char nil",
      "PLAYER_LOGIN [] 2 char nil",
      "PLAYER_ENTERING_WORLD [true,false] 2 char nil",
    ]);
    expect(session.result().errors).toEqual([]);
  });

  it("refuses to seed a variable the TOC does not declare", async () => {
    const result = (
      await preview({
        "MyAddon/MyAddon.toc": "## SavedVariables: MyAddonDB\n",
        "MyAddon/stories/fakes/db.lua": "Preview.SetSavedVariable('OtherDB', {})",
      })
    ).result();
    expect(result.errors).toMatchObject([
      {
        message: "MyAddon/stories/fakes/db.lua:1: Preview.SetSavedVariable(): OtherDB is not a saved variable in MyAddon/MyAddon.toc",
        call: "SetSavedVariable",
        phase: "load",
      },
    ]);
  });
});

describe("environment", () => {
  it("answers locale, combat, build and addon metadata from the TOC", async () => {
    const session = await startPreview({
      lua,
      files: memoryFiles({
        "MyAddon/MyAddon.toc": "## Interface: 16001\n## Title: My Addon\n## Version: 1.2.3\nCore.lua",
        "MyAddon/Core.lua": [
          "print(GetLocale(), InCombatLockdown(), GetBuildInfo())",
          "print(C_AddOns.GetAddOnMetadata('MyAddon', 'Version'), GetAddOnMetadata('myaddon', 'title'), C_AddOns.GetAddOnMetadata('Other', 'Title'))",
          "print(C_AddOns.IsAddOnLoaded('MyAddon'))",
          "local f = CreateFrame('Frame')",
          "f:RegisterEvent('ADDON_LOADED')",
          "f:SetScript('OnEvent', function() print(C_AddOns.IsAddOnLoaded('MyAddon')) print(C_AddOns.IsAddOnLoaded('Other')) end)",
        ].join("\n"),
      }),
      measurer: fakeTextMeasurer,
      addon: "MyAddon",
      story: null,
      clientBuild: { version: "1.15.8", build: "65000", date: "Dec 1 2026", interfaceVersion: 16001 },
    });
    expect(session.printed).toEqual([
      "enUS false 1.15.8 65000 Dec 1 2026 16001",
      "1.2.3 My Addon nil",
      "true false",
      "true true",
      "false false",
    ]);
  });

  it("takes the interface version from the TOC without a client build", async () => {
    const session = await preview({ "MyAddon/MyAddon.toc": "## Interface: 16001\nCore.lua", "MyAddon/Core.lua": "print(select('#', GetBuildInfo()), select(4, GetBuildInfo()))" });
    expect(session.printed).toEqual(["4 16001"]);
  });
});
