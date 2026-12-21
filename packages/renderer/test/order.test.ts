import { describe, expect, it } from "vitest";
import type { FrameNode } from "@wow-storybook/contracts";
import { paintOrder, toCssBox } from "../src/order.ts";

function node(overrides: Partial<FrameNode> & Pick<FrameNode, "id">): FrameNode {
  return {
    name: null,
    objectType: "Frame",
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
    texture: null,
    atlas: null,
    colorTexture: null,
    texCoords: null,
    vertexColor: null,
    line: null,
    ...overrides,
  };
}

const ids = (nodes: FrameNode[]): number[] => nodes.map((n) => n.id);

describe("paintOrder", () => {
  it("sorts frames by strata, then level, then creation order", () => {
    const nodes = [
      node({ id: 1, strata: "HIGH", level: 1 }),
      node({ id: 2, strata: "BACKGROUND", level: 9 }),
      node({ id: 3, strata: "HIGH", level: 0 }),
      node({ id: 4, strata: "HIGH", level: 1 }),
      node({ id: 5, strata: "TOOLTIP", level: 0 }),
    ];
    expect(ids(paintOrder(nodes))).toEqual([2, 3, 1, 4, 5]);
  });

  it("draws regions with their frame by layer, sub level, then creation order", () => {
    const nodes = [
      node({ id: 1, strata: "MEDIUM", level: 1 }),
      node({ id: 2, parentId: 1, drawLayer: "OVERLAY", subLevel: 0 }),
      node({ id: 3, parentId: 1, drawLayer: "BACKGROUND", subLevel: 2 }),
      node({ id: 4, parentId: 1, drawLayer: "BACKGROUND", subLevel: -1 }),
      node({ id: 5, parentId: 1, drawLayer: "ARTWORK", subLevel: 0 }),
      node({ id: 6, parentId: 1, drawLayer: "ARTWORK", subLevel: 0 }),
    ];
    expect(ids(paintOrder(nodes))).toEqual([1, 4, 3, 5, 6, 2]);
  });

  it("keeps a region below a frame on a higher level but above a lower one", () => {
    const nodes = [
      node({ id: 1, strata: "MEDIUM", level: 5 }),
      node({ id: 2, parentId: 1, drawLayer: "OVERLAY", subLevel: 7 }),
      node({ id: 3, strata: "MEDIUM", level: 6 }),
      node({ id: 4, parentId: 3, drawLayer: "BACKGROUND", subLevel: 0 }),
    ];
    expect(ids(paintOrder(nodes))).toEqual([1, 2, 3, 4]);
  });

  it("puts a region of a lower strata frame under a frame of a higher strata", () => {
    const nodes = [
      node({ id: 1, strata: "HIGH", level: 0 }),
      node({ id: 2, strata: "LOW", level: 50 }),
      node({ id: 3, parentId: 2, drawLayer: "HIGHLIGHT", subLevel: 7 }),
    ];
    expect(ids(paintOrder(nodes))).toEqual([2, 3, 1]);
  });
});

describe("toCssBox", () => {
  it("converts a bottom-left rectangle to a top-left box", () => {
    expect(toCssBox({ left: 10, bottom: 100, width: 50, height: 20 }, 768)).toEqual({
      left: 10,
      top: 648,
      width: 50,
      height: 20,
    });
  });

  it("maps a rectangle touching the screen bottom to the bottom of the page", () => {
    expect(toCssBox({ left: 0, bottom: 0, width: 5, height: 5 }, 768).top).toBe(763);
  });
});
