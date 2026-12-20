import { describe, expect, it } from "vitest";
import type { FrameNode, FrameSnapshot, Recording, Rect } from "@wow-storybook/contracts";
import { ClientBuildMismatchError, compareLayout, formatDifferences } from "../src/compare.ts";

function node(id: number, name: string | null, objectType: string, parentId: number | null, rect: Rect | null): FrameNode {
  return {
    id,
    name,
    objectType,
    parentId,
    rect,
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

const rect = (left: number, bottom: number, width: number, height: number): Rect => ({ left, bottom, width, height });

const recording = (frames: Array<{ path: string; rect: Rect | null }>): Recording => ({
  schemaVersion: 1,
  addon: "A",
  story: "s",
  clientBuild: "11.0.2",
  interfaceVersion: 110002,
  screen: { width: 1365.33, height: 768 },
  uiScale: 1,
  frames: frames.map((frame) => ({ ...frame, objectType: "Frame", shown: true })),
});

const snapshot = (nodes: FrameNode[]): FrameSnapshot => ({ screen: { width: 1365.33, height: 768 }, nodes });

describe("compareLayout", () => {
  it("reports a button 12 units right as moved", () => {
    const diffs = compareLayout(
      recording([
        { path: "Root", rect: rect(0, 0, 200, 100) },
        { path: "Root.c1", rect: rect(10, 10, 80, 20) },
      ]),
      snapshot([node(1, "Root", "Frame", null, rect(0, 0, 200, 100)), node(2, null, "Button", 1, rect(22, 10, 80, 20))]),
    );
    expect(diffs).toEqual([
      {
        path: "Root.c1",
        kind: "moved",
        recorded: rect(10, 10, 80, 20),
        preview: rect(22, 10, 80, 20),
        delta: { left: 12, bottom: 0, width: 0, height: 0 },
      },
    ]);
  });

  it("ignores differences within tolerance and honours a custom one", () => {
    const rec = recording([{ path: "Root", rect: rect(0, 0, 100, 100) }]);
    const snap = snapshot([node(1, "Root", "Frame", null, rect(0.5, -0.4, 100.5, 99.6))]);
    expect(compareLayout(rec, snap)).toEqual([]);
    expect(compareLayout(rec, snap, { tolerance: 0.1 })).toHaveLength(1);
  });

  it("emits resized with the full delta when both moved and resized", () => {
    const diffs = compareLayout(
      recording([{ path: "Root", rect: rect(0, 0, 100, 100) }]),
      snapshot([node(1, "Root", "Frame", null, rect(5, 0, 110, 100))]),
    );
    expect(diffs[0]).toMatchObject({ kind: "resized", delta: { left: 5, bottom: 0, width: 10, height: 0 } });
  });

  it("reports unknown-in-game for a null recorded rect", () => {
    const diffs = compareLayout(
      recording([{ path: "Root", rect: null }]),
      snapshot([node(1, "Root", "Frame", null, rect(0, 0, 100, 100))]),
    );
    expect(diffs).toEqual([
      { path: "Root", kind: "unknown-in-game", recorded: null, preview: rect(0, 0, 100, 100), delta: null },
    ]);
  });

  it("reports missing-in-preview and missing-in-game", () => {
    const diffs = compareLayout(
      recording([
        { path: "Root", rect: rect(0, 0, 100, 100) },
        { path: "Root.c3", rect: rect(0, 0, 10, 10) },
      ]),
      snapshot([
        node(1, "Root", "Frame", null, rect(0, 0, 100, 100)),
        node(2, null, "Texture", 1, rect(0, 0, 5, 5)),
        node(3, "Unrelated", "Frame", null, rect(0, 0, 5, 5)),
      ]),
    );
    expect(diffs.map((d) => [d.path, d.kind])).toEqual([
      ["Root.c3", "missing-in-preview"],
      ["Root.r1", "missing-in-game"],
    ]);
  });

  it("throws on a client build mismatch", () => {
    const rec = recording([]);
    expect(() => compareLayout(rec, snapshot([]), { clientBuild: "11.0.5" })).toThrow(ClientBuildMismatchError);
    expect(compareLayout(rec, snapshot([]), { clientBuild: "11.0.2" })).toEqual([]);
  });
});

describe("formatDifferences", () => {
  it("prints one line per difference and a summary", () => {
    const text = formatDifferences([
      { path: "Root.c1", kind: "moved", recorded: rect(0, 0, 1, 1), preview: rect(12.3456, 0, 1, 1), delta: { left: 12.3456, bottom: -0.001, width: 0, height: 0 } },
      { path: "Root.c2", kind: "missing-in-preview", recorded: rect(0, 0, 1, 1), preview: null, delta: null },
    ]);
    expect(text).toBe(
      ["Root.c1 moved left=12.35 bottom=0 width=0 height=0", "Root.c2 missing-in-preview", "2 differences: 1 moved, 1 missing-in-preview"].join("\n"),
    );
  });

  it("summarises an empty list", () => {
    expect(formatDifferences([])).toBe("0 differences");
  });
});
