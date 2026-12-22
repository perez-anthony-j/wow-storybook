import { CLIENT_ADDONS_DIRECTORY, SHIPPED_FAKES_DIRECTORY } from "@wow-storybook/contracts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ErrorLog } from "../src/binding/errors.ts";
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

const [ROOT = ""] = CLIENT_ROOT_ADDONS;
const rootFolder = `${CLIENT_ADDONS_DIRECTORY}/${ROOT.toLowerCase()}`;
const baseFolder = `${CLIENT_ADDONS_DIRECTORY}/blizzard_base`;

function client(rootFiles: Record<string, string>, baseFiles: Record<string, string> = { "base.lua": "" }): Record<string, string> {
  return {
    [`${baseFolder}/blizzard_base.toc`]: Object.keys(baseFiles).join("\n"),
    ...Object.fromEntries(Object.entries(baseFiles).map(([name, text]) => [`${baseFolder}/${name}`, text])),
    [`${rootFolder}/${ROOT.toLowerCase()}.toc`]: `## Dependencies: Blizzard_Base\n${Object.keys(rootFiles).join("\n")}`,
    ...Object.fromEntries(Object.entries(rootFiles).map(([name, text]) => [`${rootFolder}/${name}`, text])),
  };
}

function preview(files: Record<string, string>, story: string | null = null) {
  return startPreview({ lua, files: memoryFiles(files), measurer: fakeTextMeasurer, addon: "MyAddon", story });
}

describe("client code", () => {
  it("loads the shipped stand-ins for the client's FrameXML after the other shipped fakes, and only when there is no client code", async () => {
    const shipped = {
      [`${SHIPPED_FAKES_DIRECTORY}/Zeta.lua`]: "print('c api fake')",
      [`${SHIPPED_FAKES_DIRECTORY}/FrameXML/Alpha.lua`]: "print('stand-in')",
      "MyAddon/MyAddon.toc": "Core.lua",
      "MyAddon/Core.lua": "",
    };
    expect((await preview(shipped)).printed).toEqual(["c api fake", "stand-in"]);
    lua.close();
    lua = await createLuaRuntime();
    expect((await preview({ ...shipped, ...client({ "root.lua": "print('client')" }) })).printed).toEqual(["c api fake", "client"]);
  });

  it("loads after the shipped fakes and before the addon's fakes, dependencies first, with each addon's name and namespace", async () => {
    const session = await preview({
      [`${SHIPPED_FAKES_DIRECTORY}/Fake.lua`]: "print('shipped fake')",
      ...client({ "root.lua": "local name, ns = ...\nprint('root', name, ns.base)" }, { "base.lua": "local name, ns = ...\nns.base = 'own'\nprint('base', name)" }),
      "MyAddon/stories/fakes/Fake.lua": "print('addon fake')",
      "MyAddon/MyAddon.toc": "Core.lua",
      "MyAddon/Core.lua": "print('addon')",
    });
    expect(session.printed).toEqual(["shipped fake", "base Blizzard_Base", `root ${ROOT} nil`, "addon fake", "addon"]);
    expect(session.result().client?.addons).toEqual(["Blizzard_Base", ROOT]);
  });

  it("keeps errors and unmodelled XML from client files out of the addon's", async () => {
    const result = (
      await preview({
        ...client({ "broken.lua": "error('client broke')", "frames.xml": '<Ui><Frame name="ClientFrame"><Frobnicate/></Frame></Ui>' }),
        "MyAddon/MyAddon.toc": "Core.lua",
        "MyAddon/Core.lua": "error('addon broke')",
      })
    ).result();
    expect(result.errors.map((error) => error.message)).toEqual(["MyAddon/Core.lua:1: addon broke"]);
    expect(result.client?.errors.map((error) => [error.message, error.phase])).toEqual([[`${rootFolder}/broken.lua:1: client broke`, "load"]]);
    expect(result.client?.notModelled.map((entry) => entry.file)).toEqual([`${rootFolder}/frames.xml`]);
    expect(result.notModelled).toEqual([]);
  });

  it("files an error whose innermost location is a client file under the client, also when addon code called it, with the addon's caller in its stack", async () => {
    const result = (
      await preview({
        ...client({
          "events.lua": [
            "local frame = CreateFrame('Frame')",
            "frame:RegisterEvent('PLAYER_LOGIN')",
            "frame:SetScript('OnEvent', function() error('client handler broke') end)",
            "function ClientHelper(value) return value.field end",
          ].join("\n"),
        }),
        "MyAddon/MyAddon.toc": "Core.lua\nOwn.lua",
        "MyAddon/Core.lua": "ClientHelper(nil)",
        "MyAddon/Own.lua": "local broken = nil\nprint(broken.field)",
      })
    ).result();
    expect(result.errors.map((error) => [error.file, error.line])).toEqual([["MyAddon/Own.lua", 2]]);
    expect(result.client?.errors.map((error) => [error.file, error.line, error.phase])).toEqual([
      [`${rootFolder}/events.lua`, 4, "load"],
      [`${rootFolder}/events.lua`, 3, "event"],
    ]);
    expect(result.client?.errors[0]?.stack).toContain("MyAddon/Core.lua:1:");
  });

  it("files what goes wrong building a CreateFrame from client templates only under the client, at the addon's calling line", async () => {
    const result = (
      await preview({
        ...client({
          "templates.xml": [
            "<Ui>",
            '  <Frame name="ClientTemplate" mixin="MissingClientMixin" virtual="true">',
            "    <Scripts><OnLoad>error('client template broke')</OnLoad></Scripts>",
            "  </Frame>",
            "</Ui>",
          ].join("\n"),
        }),
        "MyAddon/MyAddon.toc": "Templates.xml\nCore.lua",
        "MyAddon/Templates.xml": '<Ui><Frame name="AddonTemplate" virtual="true"/></Ui>',
        "MyAddon/Core.lua": "CreateFrame('Frame', nil, UIParent, 'ClientTemplate')\nCreateFrame('Frame', nil, UIParent, 'ClientTemplate, AddonTemplate')",
      })
    ).result();
    expect(result.client?.errors.map((error) => error.message)).toEqual([
      'MyAddon/Core.lua:1: <Frame> mixin "MissingClientMixin" is not a table',
      `${rootFolder}/templates.xml:3: client template broke`,
      `${rootFolder}/templates.xml:3: client template broke`,
    ]);
    expect(result.errors.map((error) => error.message)).toEqual(['MyAddon/Core.lua:2: <Frame> mixin "MissingClientMixin" is not a table']);
  });

  it("fires ADDON_LOADED after each client addon and reports the client addons as loaded", async () => {
    const session = await preview({
      ...client({ "root.lua": "print('root sees base', C_AddOns.IsAddOnLoaded('Blizzard_Base'))" }, {
        "base.lua": [
          "local frame = CreateFrame('Frame')",
          "frame:RegisterEvent('ADDON_LOADED')",
          "frame:SetScript('OnEvent', function(_, _, name) print('loaded', name) end)",
        ].join("\n"),
      }),
      "MyAddon/MyAddon.toc": "Core.lua",
      "MyAddon/Core.lua": "print('addon sees root', C_AddOns.IsAddOnLoaded('" + ROOT.toLowerCase() + "'), C_AddOns.GetAddOnMetadata('" + ROOT + "', 'Dependencies'))",
    });
    expect(session.printed).toEqual(["loaded Blizzard_Base", "root sees base true true", `loaded ${ROOT}`, "addon sees root true Blizzard_Base", "loaded MyAddon"]);
  });

  it("keeps capturing print after client code installs its own print handler", async () => {
    const session = await preview({
      ...client({
        "print.lua": [
          "local handler = function(...) end",
          "function setprinthandler(func) handler = func end",
          "function print(...) handler(...) end",
        ].join("\n"),
      }),
      "MyAddon/MyAddon.toc": "Core.lua",
      "MyAddon/Core.lua": "print('from addon', 2)",
    });
    expect(session.printed).toEqual(["from addon 2"]);
  });

  it("is absent from the result when there is no client code", async () => {
    const result = (await preview({ "MyAddon/MyAddon.toc": "Core.lua", "MyAddon/Core.lua": "" })).result();
    expect(result).not.toHaveProperty("client");
  });
});

describe("ErrorLog", () => {
  it("files errors as the client's while the client's addons load", () => {
    let loadingClient = true;
    const log = new ErrorLog(lua, () => loadingClient);
    log.record({ message: "no such file", file: null, line: null, call: null, stack: null });
    loadingClient = false;
    log.record({ message: "MyAddon/Core.lua:1: addon broke", file: "MyAddon/Core.lua", line: 1, call: null, stack: null });
    expect(log.clientRecords.map((record) => record.message)).toEqual(["no such file"]);
    expect(log.records.map((record) => record.message)).toEqual(["MyAddon/Core.lua:1: addon broke"]);
  });
});

describe("ErrorLog.duringClient", () => {
  it("files errors as the addon's again after an action that throws", () => {
    const log = new ErrorLog(lua, () => false);
    expect(() =>
      log.duringClient(() => {
        throw new Error("host failure");
      }),
    ).toThrow("host failure");
    log.record({ message: "MyAddon/Core.lua:1: addon broke", file: "MyAddon/Core.lua", line: 1, call: null, stack: null });
    expect(log.records.map((record) => record.message)).toEqual(["MyAddon/Core.lua:1: addon broke"]);
    expect(log.clientRecords).toEqual([]);
  });
});
