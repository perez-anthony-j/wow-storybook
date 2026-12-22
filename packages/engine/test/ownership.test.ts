import { CLIENT_ADDONS_DIRECTORY, SHIPPED_FAKES_DIRECTORY, type FrameNode, type NodeOwner } from "@wow-storybook/contracts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Ownership } from "../src/binding/ownership.ts";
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

function client(files: Record<string, string>): Record<string, string> {
  return {
    [`${rootFolder}/${ROOT.toLowerCase()}.toc`]: Object.keys(files).join("\n"),
    ...Object.fromEntries(Object.entries(files).map(([name, text]) => [`${rootFolder}/${name}`, text])),
  };
}

const CLIENT: NodeOwner = { kind: "client", addon: null };
const ADDON: NodeOwner = { kind: "addon", addon: "MyAddon" };
const STORY: NodeOwner = { kind: "story", addon: null };
const FAKE: NodeOwner = { kind: "fake", addon: null };

async function nodes(files: Record<string, string>, story: string | null = null): Promise<Map<string, FrameNode>> {
  const session = await startPreview({ lua, files: memoryFiles(files), measurer: fakeTextMeasurer, addon: "MyAddon", story });
  const result = session.result();
  expect([...result.errors, ...(result.client?.errors ?? [])]).toEqual([]);
  return new Map(result.snapshot.nodes.flatMap((node) => (node.name === null ? [] : [[node.name, node]])));
}

function owners(byName: Map<string, FrameNode>, names: readonly string[]): Record<string, NodeOwner | undefined> {
  return Object.fromEntries(names.map((name) => [name, byName.get(name)?.owner]));
}

describe("node ownership", () => {
  it("gives the client's frames to the client and the addon's to the addon, template children and XML frames included", async () => {
    const byName = await nodes({
      ...client({
        "Shared.xml": [
          "<Ui>",
          '  <Frame name="ClientPanelTemplate" virtual="true">',
          '    <Layers><Layer><Texture name="$parentBg"/></Layer></Layers>',
          '    <Frames><Frame name="$parentInset"/></Frames>',
          "  </Frame>",
          '  <Frame name="ClientPanel" inherits="ClientPanelTemplate"/>',
          "</Ui>",
        ].join("\n"),
      }),
      "MyAddon/MyAddon.toc": "Libs/Lib.lua\nWindow.xml\nCore.lua",
      "MyAddon/Libs/Lib.lua": "CreateFrame('Frame', 'EmbeddedLibFrame')",
      "MyAddon/Window.xml": '<Ui><Frame name="XmlWindow" parent="UIParent"><Frames><Frame name="$parentChild"/></Frames></Frame></Ui>',
      "MyAddon/Core.lua": "CreateFrame('Frame', 'AddonPanel', UIParent, 'ClientPanelTemplate')",
    });
    expect(owners(byName, ["UIParent", "ClientPanel", "ClientPanelBg", "ClientPanelInset"])).toEqual({
      UIParent: CLIENT,
      ClientPanel: CLIENT,
      ClientPanelBg: CLIENT,
      ClientPanelInset: CLIENT,
    });
    expect(owners(byName, ["AddonPanel", "AddonPanelBg", "AddonPanelInset", "EmbeddedLibFrame", "XmlWindow", "XmlWindowChild"])).toEqual({
      AddonPanel: ADDON,
      AddonPanelBg: ADDON,
      AddonPanelInset: ADDON,
      EmbeddedLibFrame: ADDON,
      XmlWindow: ADDON,
      XmlWindowChild: ADDON,
    });
  });

  it("gives the client what client code creates from a client template with CreateFrame while it loads", async () => {
    const byName = await nodes({
      ...client({
        "Templates.xml": '<Ui><Frame name="ClientListTemplate" virtual="true"><Frames><Frame name="$parentRow"/></Frames></Frame></Ui>',
        "Lists.lua": "CreateFrame('Frame', 'ClientMadeList', UIParent, 'ClientListTemplate')",
      }),
      "MyAddon/MyAddon.toc": "Core.lua",
      "MyAddon/Core.lua": "",
    });
    expect(owners(byName, ["ClientMadeList", "ClientMadeListRow"])).toEqual({ ClientMadeList: CLIENT, ClientMadeListRow: CLIENT });
  });

  it("gives the addon what client code creates while the addon's code is on the stack, and the client what it creates at load", async () => {
    const byName = await nodes({
      ...client({
        "Lists.lua": [
          "local made = 0",
          "function ClientMakeList(parent)",
          "  made = made + 1",
          "  return CreateFrame('Frame', 'ClientList' .. made, parent)",
          "end",
          "ClientMakeList(UIParent)",
        ].join("\n"),
      }),
      "MyAddon/MyAddon.toc": "Core.lua",
      "MyAddon/Core.lua": "ClientMakeList(UIParent)",
    });
    expect(owners(byName, ["ClientList1", "ClientList2"])).toEqual({ ClientList1: CLIENT, ClientList2: ADDON });
  });

  it("gives a dependency its own frames and the addon what the dependency creates for it", async () => {
    const byName = await nodes({
      "MyAddon/MyAddon.toc": "## Dependencies: LibGui\nCore.lua",
      "MyAddon/Core.lua": "LibGuiCreate('ForAddon')",
      "LibGui/LibGui.toc": "LibGui.lua",
      "LibGui/LibGui.lua": "function LibGuiCreate(name) return CreateFrame('Frame', name, UIParent) end\nLibGuiCreate('LibGuiOwn')",
    });
    expect(owners(byName, ["LibGuiOwn", "ForAddon"])).toEqual({ LibGuiOwn: { kind: "dependency", addon: "LibGui" }, ForAddon: ADDON });
  });

  it("finds a dependency deep in the middle of a long call stack", async () => {
    const byName = await nodes(
      {
        ...client({ "Deep.lua": "function ClientDeep(depth, action) if depth == 0 then return action() end return (ClientDeep(depth - 1, action)) end" }),
        "MyAddon/MyAddon.toc": "## Dependencies: LibGui\nCore.lua",
        "MyAddon/Core.lua": "",
        "LibGui/LibGui.toc": "LibGui.lua",
        "LibGui/LibGui.lua": "function LibGuiDeep() return (ClientDeep(15, function() return CreateFrame('Frame', 'DeepFrame', UIParent) end)) end",
        "MyAddon/stories/deep.story.lua": "ClientDeep(15, LibGuiDeep)",
      },
      "deep",
    );
    expect(byName.get("DeepFrame")?.owner).toEqual({ kind: "dependency", addon: "LibGui" });
  });

  it("gives the story what it creates itself and the addon what the story asks the addon to create", async () => {
    const byName = await nodes(
      {
        "MyAddon/MyAddon.toc": "Core.lua",
        "MyAddon/Core.lua": "function MyAddonOpen() CreateFrame('Frame', 'Opened', UIParent) end",
        "MyAddon/stories/open.story.lua": "CreateFrame('Frame', 'StoryFrame', UIParent)\nMyAddonOpen()",
      },
      "open",
    );
    expect(owners(byName, ["StoryFrame", "Opened"])).toEqual({ StoryFrame: STORY, Opened: ADDON });
  });

  it("gives the shipped fakes and the addon's fakes their frames as fakes", async () => {
    const byName = await nodes({
      [`${SHIPPED_FAKES_DIRECTORY}/Chat.lua`]: "CreateFrame('Frame', 'ShippedFakeFrame', UIParent)",
      "MyAddon/stories/fakes/Vendor.lua": "CreateFrame('Frame', 'AddonFakeFrame', UIParent)",
      "MyAddon/MyAddon.toc": "Core.lua",
      "MyAddon/Core.lua": "",
    });
    expect(owners(byName, ["ShippedFakeFrame", "AddonFakeFrame"])).toEqual({ ShippedFakeFrame: FAKE, AddonFakeFrame: FAKE });
  });

  it("gives what client code alone creates on an addon frame to the addon, and keeps the owner when a frame is reparented", async () => {
    const byName = await nodes({
      ...client({
        "Deferred.lua": [
          "function ClientDecorateLater(frame)",
          "  C_Timer.After(0, function()",
          "    frame:CreateTexture(frame:GetName() .. 'Glow')",
          "    CreateFrame('Frame', frame:GetName() .. 'Badge', frame)",
          "    CreateFrame('Frame', 'ClientLoose', UIParent)",
          "  end)",
          "end",
          "CreateFrame('Frame', 'ClientMoved', UIParent)",
        ].join("\n"),
      }),
      "MyAddon/MyAddon.toc": "Core.lua",
      "MyAddon/Core.lua": [
        "local window = CreateFrame('Frame', 'Window', UIParent)",
        "ClientDecorateLater(window)",
        "ClientMoved:SetParent(window)",
        "CreateFrame('Frame', 'AddonMoved', window):SetParent(UIParent)",
      ].join("\n"),
    });
    expect(owners(byName, ["WindowGlow", "WindowBadge", "ClientLoose", "ClientMoved", "AddonMoved"])).toEqual({
      WindowGlow: ADDON,
      WindowBadge: ADDON,
      ClientLoose: CLIENT,
      ClientMoved: CLIENT,
      AddonMoved: ADDON,
    });
  });

  it("records who showed a client frame when it was not client code", async () => {
    const byName = await nodes(
      {
        ...client({
          "Tips.lua": [
            "for _, name in ipairs({ 'ClientTip', 'ClientMenu', 'ClientAlert', 'ClientBanner' }) do",
            "  CreateFrame('Frame', name, UIParent):Hide()",
            "end",
            "function ClientShowMenu() ClientMenu:Show() end",
            "ClientAlert:Show()",
          ].join("\n"),
        }),
        "MyAddon/MyAddon.toc": "Core.lua",
        "MyAddon/Core.lua": "ClientTip:Show()\nClientShowMenu()",
        "MyAddon/stories/hover.story.lua": "ClientBanner:SetShown(true)",
      },
      "hover",
    );
    const shownBy = Object.fromEntries(["ClientTip", "ClientMenu", "ClientAlert", "ClientBanner"].map((name) => [name, byName.get(name)?.shownBy]));
    expect(shownBy).toEqual({ ClientTip: ADDON, ClientMenu: ADDON, ClientAlert: undefined, ClientBanner: STORY });
  });
});

describe("Ownership", () => {
  it("is back to the stack's owner after an action that throws", () => {
    const ownership = new Ownership(() => [], "MyAddon");
    expect(() =>
      ownership.during(ADDON, () => {
        throw new Error("host failure");
      }),
    ).toThrow("host failure");
    expect(ownership.running()).toEqual(CLIENT);
  });

  it("does not walk the stack while the addon's own files load", () => {
    let walks = 0;
    const ownership = new Ownership(() => {
      walks += 1;
      return [];
    }, "MyAddon");
    let running: NodeOwner | null = null;
    ownership.during(ADDON, () => {
      running = ownership.running();
    });
    expect(running).toEqual(ADDON);
    expect(walks).toBe(0);
  });
});
