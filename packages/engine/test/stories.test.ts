import type { FrameNode } from "@wow-storybook/contracts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createLuaRuntime, fakeTextMeasurer, runPreview, startPreview, type WowLuaRuntime } from "../src/index.ts";
import { memoryFiles } from "./fixtures/files.ts";

let lua: WowLuaRuntime;

beforeEach(async () => {
  lua = await createLuaRuntime();
});

afterEach(() => {
  lua.close();
});

const WINDOW_ADDON = {
  "MyAddon/MyAddon.toc": "## Interface: 16001\nCore.lua",
  "MyAddon/Core.lua": [
    "local addonName, ns = ...",
    "local window = CreateFrame('Frame', 'MyAddonWindow', UIParent)",
    "window:SetSize(200, 100)",
    "window:SetPoint('CENTER')",
    "window:Hide()",
    "window:RegisterEvent('BAG_UPDATE')",
    "window:SetScript('OnEvent', function(self, event, bag) print(event, bag) end)",
    "SLASH_MYADDON1 = '/myaddon'",
    "SLASH_MYADDON2 = '/ma'",
    "SlashCmdList.MYADDON = function(message)",
    "  print('slash', '[' .. message .. ']')",
    "  if message == 'show' then window:Show() end",
    "end",
  ].join("\n"),
};

function named(nodes: readonly FrameNode[], name: string): FrameNode | undefined {
  return nodes.find((node) => node.name === name);
}

function preview(files: Record<string, string>, story: string | null) {
  return startPreview({ lua, files: memoryFiles(files), measurer: fakeTextMeasurer, addon: "MyAddon", story });
}

describe("fakes", () => {
  it("runs shipped fakes, then addon fakes, each in name order, so an addon fake overrides a shipped one", async () => {
    const session = await preview(
      {
        "MyAddon/MyAddon.toc": "Core.lua",
        "MyAddon/Core.lua": "print(UnitName('player'), GetMoney(), FakeOrder)",
        "__fakes__/b_money.lua": "function GetMoney() return 100 end\nFakeOrder = (FakeOrder or '') .. 'b'",
        "__fakes__/a_unit.lua": "function UnitName() return 'Shipped' end\nFakeOrder = (FakeOrder or '') .. 'a'",
        "__fakes__/README.md": "not Lua",
        "MyAddon/stories/fakes/unit.lua": "function UnitName() return 'Addon' end\nFakeOrder = FakeOrder .. 'c'",
      },
      null,
    );
    expect(session.printed).toEqual(["Addon 100 abc"]);
    expect(session.result().errors).toEqual([]);
  });

  it("exposes Preview to fakes and stories only", async () => {
    const session = await preview(
      {
        "MyAddon/MyAddon.toc": "Core.lua",
        "MyAddon/Core.lua": "print('addon', type(Preview))",
        "MyAddon/stories/fakes/check.lua": "print('fake', type(Preview))",
        "MyAddon/stories/check.story.lua": "print('story', type(Preview))",
      },
      "check",
    );
    expect(session.printed).toEqual(["fake table", "addon nil", "story table"]);
  });
});

describe("stories", () => {
  it("opens a hidden window through a slash command", async () => {
    const files = { ...WINDOW_ADDON, "MyAddon/stories/open.story.lua": "Preview.RunSlashCommand('/MA   show')" };
    const result = await runPreview({ lua, files: memoryFiles(files), measurer: fakeTextMeasurer, addon: "MyAddon", story: "open" });
    expect(result.addon).toBe("MyAddon");
    expect(result.story).toBe("open");
    expect(result.errors).toEqual([]);
    expect(named(result.snapshot.nodes, "MyAddonWindow")).toMatchObject({ shown: true, visible: true, rect: { width: 200, height: 100 } });
  });

  it("leaves the window hidden without the story", async () => {
    const result = (await preview(WINDOW_ADDON, null)).result();
    expect(result.story).toBeNull();
    expect(named(result.snapshot.nodes, "MyAddonWindow")?.visible).toBe(false);
  });

  it("delivers Preview.FireEvent to a registered frame", async () => {
    const session = await preview({ ...WINDOW_ADDON, "MyAddon/stories/bags.story.lua": "Preview.FireEvent('BAG_UPDATE', 3)\nPreview.FireEvent('UNREGISTERED')" }, "bags");
    expect(session.printed).toEqual(["BAG_UPDATE 3"]);
  });

  it("advances the clock with Preview.Advance", async () => {
    const story = "C_Timer.After(5, function() print('five seconds') end)\nPreview.Advance(4)\nprint('four')\nPreview.Advance(1)";
    const session = await preview({ ...WINDOW_ADDON, "MyAddon/stories/wait.story.lua": story }, "wait");
    expect(session.printed).toEqual(["four", "five seconds"]);
  });

  it("records a slash command for which nothing is registered as a story error", async () => {
    const session = await preview({ ...WINDOW_ADDON, "MyAddon/stories/bad.story.lua": "Preview.RunSlashCommand('/nothing')\nprint('unreached')" }, "bad");
    expect(session.printed).toEqual([]);
    expect(session.result().errors).toEqual([
      {
        message: "MyAddon/stories/bad.story.lua:1: Preview.RunSlashCommand(): no handler is registered for /nothing",
        file: "MyAddon/stories/bad.story.lua",
        line: 1,
        call: "RunSlashCommand",
        stack: expect.stringContaining("MyAddon/stories/bad.story.lua:1: in main chunk"),
        phase: "story",
      },
    ]);
  });

  it("records an error inside a slash command handler and continues the story", async () => {
    const files = {
      ...WINDOW_ADDON,
      "MyAddon/Extra.lua": "SLASH_BROKEN1 = '/broken'\nSlashCmdList.BROKEN = function() error('handler failed') end",
      "MyAddon/MyAddon.toc": "Core.lua\nExtra.lua",
      "MyAddon/stories/broken.story.lua": "Preview.RunSlashCommand('/broken')\nprint('continued')",
    };
    const session = await preview(files, "broken");
    expect(session.printed).toEqual(["continued"]);
    expect(session.result().errors).toMatchObject([{ message: "MyAddon/Extra.lua:2: handler failed", phase: "story" }]);
  });

  it("reports a missing story in the result", async () => {
    const result = (await preview(WINDOW_ADDON, "absent")).result();
    expect(result.errors).toEqual([
      { message: "Story not found: MyAddon/stories/absent.story.lua", file: null, line: null, call: null, stack: null, phase: "story" },
    ]);
  });
});
