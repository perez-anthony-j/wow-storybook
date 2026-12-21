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

function preview(files: Record<string, string>, addon = "MyAddon") {
  return startPreview({ lua, files: memoryFiles(files), measurer: fakeTextMeasurer, addon, story: null });
}

describe("addon dependencies", () => {
  it("loads sibling dependencies first, each once with its own name and namespace, and fires ADDON_LOADED after each", async () => {
    const session = await preview({
      "MyAddon/MyAddon.toc": "## Dependencies: LibB\n## OptionalDeps: LibA, Missing\nCore.lua",
      "MyAddon/Core.lua": "local name, ns = ...\nprint(name, ns.fromLib, LibAValue, LibBValue)",
      "LibA/LibA.toc": "LibA.lua",
      "LibA/LibA.lua": [
        "local name, ns = ...",
        "ns.fromLib = 'mine'",
        "LibAValue = name",
        "local frame = CreateFrame('Frame')",
        "frame:RegisterEvent('ADDON_LOADED')",
        "frame:SetScript('OnEvent', function(_, _, loaded) print('loaded', loaded) end)",
      ].join("\n"),
      "LibB/LibB.toc": "## Dependencies: LibA\nLibB.lua",
      "LibB/LibB.lua": "LibBValue = LibAValue .. '+B'",
    });
    expect(session.printed).toEqual(["loaded LibA", "loaded LibB", "MyAddon nil LibA LibA+B", "loaded MyAddon"]);
    expect(session.result().errors).toEqual([]);
  });

  it("does not run the addon when a required dependency is missing, and says so", async () => {
    const session = await preview({ "MyAddon/MyAddon.toc": "## RequiredDeps: LibGone\nCore.lua", "MyAddon/Core.lua": "print('ran')" });
    expect(session.printed).toEqual([]);
    expect(session.result().errors).toEqual([
      { message: "MyAddon was not loaded: its dependency LibGone is missing", file: "MyAddon/MyAddon.toc", line: null, call: null, stack: null, phase: "load" },
    ]);
  });

  it("records an error inside a dependency against the dependency's file", async () => {
    const result = (
      await preview({ "MyAddon/MyAddon.toc": "## Dependencies: LibA\nCore.lua", "MyAddon/Core.lua": "", "LibA/LibA.toc": "LibA.lua", "LibA/LibA.lua": "error('lib broke')" })
    ).result();
    expect(result.errors.map((error) => [error.message, error.file])).toEqual([["LibA/LibA.lua:1: lib broke", "LibA/LibA.lua"]]);
  });

  it("looks for dependencies beside an addon in a nested folder", async () => {
    const session = await preview(
      { "Pack/MyAddon/MyAddon.toc": "## Dependencies: LibA\nCore.lua", "Pack/MyAddon/Core.lua": "print(LibAValue)", "Pack/LibA/LibA.toc": "LibA.lua", "Pack/LibA/LibA.lua": "LibAValue = 'nested'" },
      "Pack/MyAddon",
    );
    expect(session.printed).toEqual(["nested"]);
  });

  it("takes a Blizzard_ dependency as the client's without looking for it beside the addon", async () => {
    const session = await preview({ "MyAddon/MyAddon.toc": "## Dependencies: Blizzard_Missing\nCore.lua", "MyAddon/Core.lua": "print('ran')", "Blizzard_Missing/Blizzard_Missing.toc": "X.lua", "Blizzard_Missing/X.lua": "print('wrong')" });
    expect(session.printed).toEqual(["ran"]);
    expect(session.result().errors).toEqual([]);
  });

  it("lists loaded dependencies through C_AddOns after the previewed addon", async () => {
    const session = await preview({
      "MyAddon/MyAddon.toc": "## OptionalDeps: LibA\nCore.lua",
      "MyAddon/Core.lua": "print(C_AddOns.GetNumAddOns(), C_AddOns.GetAddOnMetadata('liba', 'Version'), (C_AddOns.IsAddOnLoaded('LibA')))\nprint(C_AddOns.GetAddOnInfo(2))",
      "LibA/LibA.toc": "## Title: Lib A\n## Version: 3\nLibA.lua",
      "LibA/LibA.lua": "",
    });
    expect(session.printed).toEqual(["2 3 true", "LibA Lib A  true nil INSECURE"]);
  });
});
