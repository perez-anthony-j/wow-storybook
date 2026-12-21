import { describe, expect, it } from "vitest";
import { findClientFiles } from "../src/check-no-client-files.ts";

describe("findClientFiles", () => {
  it("flags Blizzard client files", () => {
    const flagged = findClientFiles([
      "client-data/wowf-1.60.1.71542/manifest.json",
      "packages/x/fixtures/icon.blp",
      "Fonts/615958.slug",
      "Interface/AddOns/Blizzard_AchievementUI/a.lua",
      "assets/frizqt__.TTF",
      "windows\\client-data\\x.lua",
    ]);
    expect(flagged).toHaveLength(6);
  });

  it("leaves source files alone", () => {
    expect(
      findClientFiles([
        "packages/extract/src/extract.ts",
        "docs/plans/blizzard-notes.md",
        "packages/engine/src/client-data-loader.ts",
        "README.md",
      ]),
    ).toEqual([]);
  });
});
