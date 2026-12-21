import { describe, expect, it } from "vitest";
import { locateTexture } from "../src/textures.ts";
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
