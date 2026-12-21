import type { FrameNode, FrameSnapshot, Rect } from "@wow-storybook/contracts";

export function node(id: number, overrides: Partial<FrameNode> = {}): FrameNode {
  return {
    id,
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

export const rect = (left: number, bottom: number, width: number, height: number): Rect => ({
  left,
  bottom,
  width,
  height,
});

export const label = (id: number, parentId: number | null, r: Rect, text = "x", overrides: Partial<FrameNode> = {}): FrameNode =>
  node(id, { objectType: "FontString", parentId, rect: r, text, ...overrides });

export const snapshot = (...nodes: FrameNode[]): FrameSnapshot => ({
  screen: { width: 1000, height: 800 },
  nodes,
});
