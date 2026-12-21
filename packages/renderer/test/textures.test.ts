import { describe, expect, it } from "vitest";
import { locateTexture } from "../src/textures.ts";
import type { TextureLookup } from "../src/textures.ts";

function lookup(addonFiles: Record<string, string[]>, fileIds: Record<number, string> = {}): TextureLookup & { listed: string[] } {
  const listed: string[] = [];
  return {
    listed,
    addonFiles: async (folder) => {
      listed.push(folder);
      return addonFiles[folder] ?? [];
    },
    fileIdPath: async (id) => fileIds[id] ?? null,
  };
}

describe("locateTexture", () => {
  it("maps a client path to its extracted PNG, without regard to case, slashes or extension", async () => {
    const files = lookup({});
    expect(await locateTexture("Interface\\Icons\\INV_Misc_QuestionMark", files)).toEqual({
      kind: "client",
      path: "textures/interface/icons/inv_misc_questionmark.png",
    });
    expect(await locateTexture("interface/buttons/UI-CheckBox-Up.blp", files)).toEqual({
      kind: "client",
      path: "textures/interface/buttons/ui-checkbox-up.png",
    });
    expect(files.listed).toEqual([]);
  });

  it("maps a file data ID through the texture index to its extracted PNG", async () => {
    const files = lookup({}, { 136430: "interface/minimap/minimap-trackingborder.blp" });
    expect(await locateTexture("136430", files)).toEqual({ kind: "client", path: "textures/interface/minimap/minimap-trackingborder.png" });
    expect(await locateTexture("999", files)).toBeNull();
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
      path: "textures/interface/addons/blizzard_collections/art/frame.png",
    });
  });
});
