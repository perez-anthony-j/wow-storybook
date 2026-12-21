import { CLIENT_ADDONS_DIRECTORY, SHIPPED_FAKES_DIRECTORY, type ApiDocs } from "@wow-storybook/contracts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CLIENT_ROOT_ADDONS } from "../src/loader/addons.ts";
import { createLuaRuntime, fakeTextMeasurer, startPreview, type WowLuaRuntime } from "../src/index.ts";
import { memoryFiles } from "./fixtures/files.ts";

let lua: WowLuaRuntime;

beforeEach(async () => {
  lua = await createLuaRuntime();
});

afterEach(() => {
  lua.close();
});

const docs: ApiDocs = {
  functions: [
    { name: "GetWidgetCount", returns: [{ name: "count", type: "number", nilable: false }] },
    {
      name: "C_Gadget.GetInfo",
      returns: [
        { name: "known", type: "bool", nilable: false },
        { name: "label", type: "cstring", nilable: false },
        { name: "info", type: "GadgetInfo", nilable: false },
        { name: "maybe", type: "number", nilable: true },
        { name: "level", type: "number", nilable: false, default: 7 },
        { name: "kind", type: "GadgetKind", nilable: false },
        { name: "title", type: "string", nilable: false, default: 'say "hi"\n' },
      ],
    },
    { name: "C_Gadget.Reset", returns: [] },
    { name: "C_Faked.Answer", returns: [{ name: "value", type: "number", nilable: false }] },
  ],
  enums: { GadgetKind: { Big: 3, Small: 2 }, Partial: { Old: 1, New: 2 } },
  constants: { GadgetConstants: { MAX_GADGETS: 12, NAME: "gadget" } },
};

const [ROOT = ""] = CLIENT_ROOT_ADDONS;
const rootFolder = `${CLIENT_ADDONS_DIRECTORY}/${ROOT.toLowerCase()}`;

function preview(files: Record<string, string>, apiDocs: ApiDocs | null = docs) {
  return startPreview({
    lua,
    files: memoryFiles({
      [`${SHIPPED_FAKES_DIRECTORY}/Fake.lua`]: "C_Faked = { Answer = function() return 42 end }\nEnum = { Partial = { Old = 9 } }\nFakeSawStub = C_Gadget",
      ...files,
    }),
    measurer: fakeTextMeasurer,
    addon: "MyAddon",
    story: null,
    ...(apiDocs === null ? {} : { apiDocs }),
  });
}

describe("documented API stubs", () => {
  it("define every documented function nothing else defines, returning each value's default", async () => {
    const session = await preview({
      "MyAddon/MyAddon.toc": "Core.lua",
      "MyAddon/Core.lua": [
        "print(GetWidgetCount())",
        "local known, label, info, maybe, level, kind, title = C_Gadget.GetInfo()",
        "print(known, label == '', type(info), maybe, level, kind, title == 'say \"hi\"\\n', select('#', C_Gadget.GetInfo()))",
        "print(select('#', C_Gadget.Reset()), C_Faked.Answer(), FakeSawStub)",
      ].join("\n"),
    });
    expect(session.printed).toEqual(["0", "false true table nil 7 2 true 7", "0 42 nil"]);
    expect(session.result().errors).toEqual([]);
  });

  it("add documented enums and constants without replacing values already defined", async () => {
    const session = await preview({
      "MyAddon/MyAddon.toc": "Core.lua",
      "MyAddon/Core.lua": "print(Enum.GadgetKind.Big, Enum.Partial.Old, Enum.Partial.New, Constants.GadgetConstants.MAX_GADGETS, Constants.GadgetConstants.NAME)",
    });
    expect(session.printed).toEqual(["3 9 2 12 gadget"]);
  });

  it("add a Meta table beside each documented enumeration with its lowest and highest value and member count", async () => {
    const session = await preview({
      "MyAddon/MyAddon.toc": "Core.lua",
      "MyAddon/Core.lua": "local meta = Enum.GadgetKindMeta\nprint(meta.MinValue, meta.MaxValue, meta.NumValues)",
    });
    expect(session.printed).toEqual(["2 3 2"]);
  });

  it("list each call from addon code as not modelled, and calls from client code under the client", async () => {
    const result = (
      await preview({
        [`${rootFolder}/${ROOT.toLowerCase()}.toc`]: "Root.lua",
        [`${rootFolder}/root.lua`]: "GetWidgetCount()",
        "MyAddon/MyAddon.toc": "Core.lua",
        "MyAddon/Core.lua": "for i = 1, 2 do\n  local count = GetWidgetCount()\nend\nlocal known = C_Gadget.GetInfo()\npcall(C_Gadget.Reset)",
      })
    ).result();
    expect(result.notModelled).toEqual([
      { what: "GetWidgetCount", file: "MyAddon/Core.lua", line: 2, count: 2 },
      { what: "C_Gadget.GetInfo", file: "MyAddon/Core.lua", line: 4, count: 1 },
    ]);
    expect(result.client?.notModelled).toEqual([{ what: "GetWidgetCount", file: `${rootFolder}/Root.lua`, line: 1, count: 1 }]);
  });

  it("are not defined without API documentation", async () => {
    const session = await preview({ "MyAddon/MyAddon.toc": "Core.lua", "MyAddon/Core.lua": "print(GetWidgetCount, C_Gadget, Constants)" }, null);
    expect(session.printed).toEqual(["nil nil nil"]);
  });
});
