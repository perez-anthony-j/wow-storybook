import { describe, expect, it } from "vitest";
import type { FrameNode } from "@wow-storybook/contracts";
import type { FontSpec } from "@wow-storybook/engine";
import { textStyleFor } from "../src/paint.ts";

function text(overrides: Partial<FrameNode>): FrameNode {
  return {
    id: 1,
    name: null,
    objectType: "FontString",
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
    text: "x",
    textColor: null,
    font: null,
    fontHeight: null,
    fontFlags: null,
    stringWidth: null,
    stringHeight: null,
    justifyH: null,
    justifyV: null,
    texture: null,
    atlas: null,
    colorTexture: null,
    texCoords: null,
    vertexColor: null,
    line: null,
    ...overrides,
  };
}

const record = (specs: FontSpec[]) => (font: FontSpec): string => {
  specs.push(font);
  return "family";
};

describe("textStyleFor", () => {
  it("passes the node's font path, height and flags to fontFamilyFor", () => {
    const specs: FontSpec[] = [];
    const style = textStyleFor(text({ font: "Fonts\\ARIALN.TTF", fontHeight: 14, fontFlags: "OUTLINE, MONOCHROME" }), record(specs));
    expect(specs).toEqual([{ path: "Fonts\\ARIALN.TTF", height: 14, flags: "OUTLINE, MONOCHROME" }]);
    expect(style).toEqual({ fontFamily: "family", stroke: "1px black" });
  });

  it("defaults to Friz Quadrata at height 12 with no flags", () => {
    const specs: FontSpec[] = [];
    expect(textStyleFor(text({}), record(specs))).toEqual({ fontFamily: "family", stroke: null });
    expect(specs).toEqual([{ path: "Fonts\\FRIZQT__.TTF", height: 12, flags: "" }]);
  });

  it("uses a thicker stroke for THICKOUTLINE and none for MONOCHROME", () => {
    expect(textStyleFor(text({ fontFlags: "THICKOUTLINE" }), () => "f").stroke).toBe("2px black");
    expect(textStyleFor(text({ fontFlags: "MONOCHROME" }), () => "f").stroke).toBeNull();
  });

  it("resolves the default family from the font path", () => {
    expect(textStyleFor(text({ font: "Fonts\\MORPHEUS.ttf" })).fontFamily).toBe(
      '"Morpheus", "Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif',
    );
  });
});
