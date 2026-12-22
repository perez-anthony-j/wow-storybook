import type { FrameNode } from "@wow-storybook/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadTextures, locateTexture } from "../src/textures.ts";
import type { TextureLookup } from "../src/textures.ts";

function lookup(addonFiles: Record<string, string[]>): TextureLookup & { listed: string[] } {
  const listed: string[] = [];
  return {
    listed,
    addonFiles: async (folder) => {
      listed.push(folder);
      return addonFiles[folder] ?? [];
    },
  };
}

describe("locateTexture", () => {
  it("leaves a client path to the server with forward slashes", async () => {
    const files = lookup({});
    expect(await locateTexture("Interface\\Icons\\INV_Misc_QuestionMark", files)).toEqual({
      kind: "client",
      path: "Interface/Icons/INV_Misc_QuestionMark",
    });
    expect(files.listed).toEqual([]);
  });

  it("leaves a file data ID to the server", async () => {
    const files = lookup({});
    expect(await locateTexture("136430", files)).toEqual({ kind: "clientId", id: 136430 });
    expect(files.listed).toEqual([]);
  });

  it("finds an addon's own file in its folder listing without regard to case", async () => {
    const files = lookup({ NoThanks: ["NoThanks/NoThanks.toc", "NoThanks/Media/wordmark.tga", "NoThanks/Media/icon.tga"] });
    expect(await locateTexture("Interface\\AddOns\\NoThanks\\Media\\wordmark.tga", files)).toEqual({
      kind: "addon",
      path: "NoThanks/Media/wordmark.tga",
    });
    expect(files.listed).toEqual(["NoThanks"]);
  });

  it("tries .blp then .tga for an addon path without an extension", async () => {
    const both = lookup({ A: ["A/art.tga", "A/art.blp"] });
    expect(await locateTexture("Interface\\AddOns\\A\\art", both)).toEqual({ kind: "addon", path: "A/art.blp" });
    const tgaOnly = lookup({ A: ["A/art.tga"] });
    expect(await locateTexture("Interface\\AddOns\\A\\ART", tgaOnly)).toEqual({ kind: "addon", path: "A/art.tga" });
  });

  it("falls back to client data for an addon path the addon folders do not hold", async () => {
    const files = lookup({});
    expect(await locateTexture("Interface\\AddOns\\Blizzard_Collections\\Art\\Frame", files)).toEqual({
      kind: "client",
      path: "Interface/AddOns/Blizzard_Collections/Art/Frame",
    });
  });
});

function textureNode(id: number, texture: string): FrameNode {
  return {
    id,
    name: null,
    objectType: "Texture",
    parentId: null,
    rect: null,
    anchors: [],
    shown: true,
    visible: true,
    alpha: 1,
    effectiveScale: 1,
    strata: null,
    level: null,
    drawLayer: null,
    subLevel: null,
    clipsChildren: false,
    mouseEnabled: false,
    text: null,
    textColor: null,
    font: null,
    fontHeight: null,
    fontFlags: null,
    stringWidth: null,
    stringHeight: null,
    justifyH: null,
    justifyV: null,
    texture,
    atlas: null,
    colorTexture: null,
    texCoords: null,
    vertexColor: null,
    line: null,
  };
}

describe("loadTextures", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("keeps why a texture failed, except when the server does not have it", async () => {
    const bitmap = { width: 1, height: 1 };
    vi.stubGlobal("createImageBitmap", async () => bitmap);
    vi.stubGlobal("fetch", async (url: string) => {
      if (url.includes("Good")) return new Response(new Uint8Array([1]), { status: 200 });
      if (url.includes("Stale")) return new Response("The install holds wowf build 2, but the client data is for build 1.", { status: 502 });
      if (url.includes("broken")) return new Response(new Uint8Array([0, 0, 2]), { status: 200 });
      return new Response("not found", { status: 404 });
    });
    const snapshot = {
      screen: { width: 100, height: 100 },
      nodes: [
        textureNode(1, "Interface\\Good"),
        textureNode(2, "Interface\\Missing"),
        textureNode(3, "Interface\\Stale"),
        textureNode(4, "Interface\\AddOns\\A\\broken.tga"),
      ],
    };
    const files = { readText: async () => null, list: async () => ["A/broken.tga"] };
    const { images, failures } = await loadTextures(snapshot, files, "http://preview", "t");
    expect([...images]).toEqual([["Interface\\Good", bitmap]]);
    expect(failures).toEqual([
      { texture: "Interface\\Stale", reason: "answered 502: The install holds wowf build 2, but the client data is for build 1." },
      { texture: "Interface\\AddOns\\A\\broken.tga", reason: expect.stringContaining("shorter than its header") },
    ]);
  });
});
