import { describe, expect, it } from "vitest";
import type { FrameNode, FrameSnapshot } from "@wow-storybook/contracts";
import { snapshotPaths } from "../src/paths.ts";

function node(id: number, name: string | null, objectType: string, parentId: number | null): FrameNode {
  return {
    id,
    name,
    objectType,
    parentId,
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
    fontHeight: null,
    justifyH: null,
    justifyV: null,
    texture: null,
    atlas: null,
    colorTexture: null,
    texCoords: null,
    vertexColor: null,
    line: null,
  };
}

const snapshot = (nodes: FrameNode[]): FrameSnapshot => ({ screen: { width: 1365.33, height: 768 }, nodes });

describe("snapshotPaths", () => {
  it("numbers frames and regions separately under a named root", () => {
    const paths = snapshotPaths(
      snapshot([
        node(1, "Root", "Frame", null),
        node(2, null, "Texture", 1),
        node(3, null, "Frame", 1),
        node(4, null, "Frame", 1),
        node(5, null, "FontString", 4),
        node(6, null, "Button", 4),
        node(7, null, "Line", 1),
      ]),
    );
    expect(Object.fromEntries(paths)).toEqual({
      1: "Root",
      2: "Root.r1",
      3: "Root.c1",
      4: "Root.c2",
      5: "Root.c2.r1",
      6: "Root.c2.c1",
      7: "Root.r2",
    });
  });

  it("counts named children in their parent's positions and restarts at their own name", () => {
    const paths = snapshotPaths(
      snapshot([node(1, "Root", "Frame", null), node(2, "Named", "Frame", 1), node(3, null, "Frame", 1), node(4, null, "MaskTexture", 2)]),
    );
    expect(paths.get(2)).toBe("Named");
    expect(paths.get(3)).toBe("Root.c2");
    expect(paths.get(4)).toBe("Named.r1");
  });

  it("skips unnamed roots and their unnamed descendants", () => {
    const paths = snapshotPaths(
      snapshot([node(1, null, "Frame", null), node(2, null, "Frame", 1), node(3, "Child", "Frame", 1), node(4, null, "Texture", 3)]),
    );
    expect(paths.has(1)).toBe(false);
    expect(paths.has(2)).toBe(false);
    expect(paths.get(3)).toBe("Child");
    expect(paths.get(4)).toBe("Child.r1");
  });
});
