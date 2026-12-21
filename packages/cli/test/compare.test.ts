import { describe, expect, it } from "vitest";
import type { FrameNode, FrameSnapshot, Recording, Rect } from "@wow-storybook/contracts";
import { ClientBuildMismatchError, ScreenMismatchError, compareLayout, formatDifferences, screenForRecording } from "../src/compare.ts";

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
    expect(diffs.unresolvedInPreview).toEqual([]);
    expect(diffs.differences).toEqual([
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
    const snap = snapshot([node(1, "Root", "Frame", null, rect(0.5, -0.5, 100.5, 99.5))]);
    expect(compareLayout(rec, snap).differences).toEqual([]);
    expect(compareLayout(rec, snap, { tolerance: 0.1 }).differences).toEqual([
      {
        path: "Root",
        kind: "resized",
        recorded: rect(0, 0, 100, 100),
        preview: rect(0.5, -0.5, 100.5, 99.5),
        delta: { left: 0.5, bottom: -0.5, width: 0.5, height: -0.5 },
      },
    ]);
  });

  it("emits resized with the full delta when both moved and resized", () => {
    const diffs = compareLayout(
      recording([{ path: "Root", rect: rect(0, 0, 100, 100) }]),
      snapshot([node(1, "Root", "Frame", null, rect(5, 0, 110, 100))]),
    );
    expect(diffs.differences).toEqual([
      {
        path: "Root",
        kind: "resized",
        recorded: rect(0, 0, 100, 100),
        preview: rect(5, 0, 110, 100),
        delta: { left: 5, bottom: 0, width: 10, height: 0 },
      },
    ]);
  });

  it("reports unknown-in-game for a null recorded rect", () => {
    const diffs = compareLayout(
      recording([{ path: "Root", rect: null }]),
      snapshot([node(1, "Root", "Frame", null, rect(0, 0, 100, 100))]),
    );
    expect(diffs.differences).toEqual([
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
    expect(diffs.differences.map((d) => [d.path, d.kind])).toEqual([
      ["Root.c3", "missing-in-preview"],
      ["Root.r1", "missing-in-game"],
    ]);
  });

  it("throws on a client build mismatch", () => {
    const rec = recording([]);
    expect(() => compareLayout(rec, snapshot([]), { clientBuild: "11.0.5" })).toThrow(ClientBuildMismatchError);
    expect(compareLayout(rec, snapshot([]), { clientBuild: "11.0.2" })).toEqual({ differences: [], unresolvedInPreview: [] });
  });

  it("throws ScreenMismatchError naming both sizes when the screens differ", () => {
    const rec = recording([{ path: "Root", rect: rect(0, 0, 100, 100) }]);
    const wide: FrameSnapshot = { screen: { width: 1920, height: 1080 }, nodes: [] };
    expect(() => compareLayout(rec, wide)).toThrow(ScreenMismatchError);
    expect(() => compareLayout(rec, wide)).toThrow(
      "recording was made at 1365.33x768 UI units, the preview ran at 1920x1080",
    );
  });

  it("accepts screens that differ by at most 0.01", () => {
    const rec = recording([]);
    const near: FrameSnapshot = { screen: { width: 1365.34, height: 768 }, nodes: [] };
    expect(compareLayout(rec, near)).toEqual({ differences: [], unresolvedInPreview: [] });
    const far: FrameSnapshot = { screen: { width: 1365.33, height: 768.02 }, nodes: [] };
    expect(() => compareLayout(rec, far)).toThrow(ScreenMismatchError);
  });

  it("separates a node with no rect from a path with no node", () => {
    const result = compareLayout(
      recording([
        { path: "Root", rect: rect(0, 0, 100, 100) },
        { path: "Root.c1", rect: rect(0, 0, 10, 10) },
        { path: "Root.c2", rect: rect(0, 0, 10, 10) },
      ]),
      snapshot([node(1, "Root", "Frame", null, rect(0, 0, 100, 100)), node(2, null, "Frame", 1, null)]),
    );
    expect(result.unresolvedInPreview).toEqual(["Root.c1"]);
    expect(result.differences).toEqual([
      { path: "Root.c1", kind: "missing-in-preview", recorded: rect(0, 0, 10, 10), preview: null, delta: null },
      { path: "Root.c2", kind: "missing-in-preview", recorded: rect(0, 0, 10, 10), preview: null, delta: null },
    ]);
    expect(formatDifferences(result)).toBe(
      ["Root.c1 unresolved in preview", "Root.c2 missing-in-preview", "2 differences: 1 unresolved in preview, 1 missing-in-preview"].join("\n"),
    );
  });
});

describe("screenForRecording", () => {
  it("returns the recorded screen size", () => {
    expect(screenForRecording(recording([]))).toEqual({ width: 1365.33, height: 768 });
  });
});

describe("formatDifferences", () => {
  it("prints one line per difference and a summary", () => {
    const text = formatDifferences({
      differences: [
        { path: "Root.c1", kind: "moved", recorded: rect(0, 0, 1, 1), preview: rect(12.3456, 0, 1, 1), delta: { left: 12.3456, bottom: -0.001, width: 0, height: 0 } },
        { path: "Root.c2", kind: "missing-in-preview", recorded: rect(0, 0, 1, 1), preview: null, delta: null },
      ],
      unresolvedInPreview: [],
    });
    expect(text).toBe(
      ["Root.c1 moved left=12.35 bottom=0 width=0 height=0", "Root.c2 missing-in-preview", "2 differences: 1 moved, 1 missing-in-preview"].join("\n"),
    );
  });

  it("summarises an empty list", () => {
    expect(formatDifferences({ differences: [], unresolvedInPreview: [] })).toBe("0 differences");
  });
});
