import { describe, expect, it } from "vitest";
import type { FrameNode } from "@wow-storybook/contracts";
import type { FontSpec } from "@wow-storybook/engine";
import { textStyleFor, textureCompositing, texturePattern } from "../src/paint.ts";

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

function texture(overrides: Partial<FrameNode>): FrameNode {
  return text({ objectType: "Texture", text: null, texture: "Interface\\Icons\\X", texCoords: [0, 0, 0, 1, 1, 0, 1, 1], ...overrides });
}

const close = (values: readonly number[]): number[] => values.map((value) => Math.round(value * 1e6) / 1e6 + 0);

describe("texturePattern", () => {
  it("stretches the whole image over the box by default", () => {
    const pattern = texturePattern(texture({ texCoords: null }), { width: 100, height: 50 }, { width: 10, height: 10 });
    expect(pattern?.repetition).toBe("no-repeat");
    expect(close(pattern?.matrix ?? [])).toEqual([10, 0, 0, 5, 0, 0]);
  });

  it("maps a cropped texture coordinate range onto the box", () => {
    const pattern = texturePattern(
      texture({ texCoords: [0.05, 0.05, 0.05, 0.95, 0.95, 0.05, 0.95, 0.95] }),
      { width: 18, height: 18 },
      { width: 64, height: 64 },
    );
    expect(close(pattern?.matrix ?? [])).toEqual([0.3125, 0, 0, 0.3125, -1, -1]);
  });

  it("follows rotated corner coordinates, as backdrop edges use them", () => {
    const pattern = texturePattern(texture({ texCoords: [0, 1, 1, 1, 0, 0, 1, 0] }), { width: 20, height: 10 }, { width: 10, height: 10 });
    expect(close(pattern?.matrix ?? [])).toEqual([0, 1, -2, 0, 20, 0]);
  });

  it("repeats texture coordinates past 1 when the wrap mode is REPEAT", () => {
    const pattern = texturePattern(
      texture({ texCoords: [0, 0, 0, 1, 4, 0, 4, 1], horizWrap: "REPEAT", vertWrap: "REPEAT" }),
      { width: 64, height: 16 },
      { width: 16, height: 16 },
    );
    expect(pattern?.repetition).toBe("repeat");
    expect(close(pattern?.matrix ?? [])).toEqual([1, 0, 0, 1, 0, 0]);
  });

  it("tiles at the image's own size along an axis with horizTile or vertTile", () => {
    const horizontal = texturePattern(texture({ horizTile: true }), { width: 100, height: 16 }, { width: 16, height: 32 });
    expect(horizontal?.repetition).toBe("repeat-x");
    expect(close(horizontal?.matrix ?? [])).toEqual([1, 0, 0, 0.5, 0, 0]);
    const vertical = texturePattern(texture({ vertTile: true }), { width: 16, height: 100 }, { width: 32, height: 16 });
    expect(vertical?.repetition).toBe("repeat-y");
    expect(close(vertical?.matrix ?? [])).toEqual([0.5, 0, 0, 1, 0, 0]);
  });

  it("is null when the coordinates or the box collapse to a line", () => {
    expect(texturePattern(texture({ texCoords: [0, 0, 0, 0, 0, 0, 0, 0] }), { width: 10, height: 10 }, { width: 8, height: 8 })).toBeNull();
    expect(texturePattern(texture({}), { width: 0, height: 10 }, { width: 8, height: 8 })).toBeNull();
  });
});

describe("textureCompositing", () => {
  it("leaves a plain texture alone and carries the node alpha", () => {
    expect(textureCompositing(texture({ alpha: 0.5 }))).toEqual({ opacity: 0.5, mixBlendMode: null, transform: null, filter: null });
  });

  it("multiplies in the vertex colour alpha", () => {
    expect(textureCompositing(texture({ alpha: 0.5, vertexColor: { r: 1, g: 0, b: 0, a: 0.5 } })).opacity).toBe(0.25);
  });

  it("adds for ADD, multiplies for MOD and blends normally otherwise", () => {
    expect(textureCompositing(texture({ blendMode: "ADD" })).mixBlendMode).toBe("plus-lighter");
    expect(textureCompositing(texture({ blendMode: "MOD" })).mixBlendMode).toBe("multiply");
    expect(textureCompositing(texture({ blendMode: "ALPHAKEY" })).mixBlendMode).toBeNull();
  });

  it("desaturates by the given amount and rotates counter-clockwise", () => {
    const compositing = textureCompositing(texture({ desaturation: 0.5, rotation: Math.PI / 2 }));
    expect(compositing.filter).toBe("grayscale(0.5)");
    expect(compositing.transform).toBe(`rotate(${-Math.PI / 2}rad)`);
  });
});
