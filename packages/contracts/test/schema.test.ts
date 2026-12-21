import { describe, expect, it } from "vitest";
import { LayoutReportSchema, RecordingSchema, type FrameNode } from "../src/index.ts";

const node: FrameNode = {
  id: 1,
  name: "ExampleFrame",
  objectType: "Frame",
  parentId: null,
  rect: { left: 100, bottom: 200, width: 300, height: 150 },
  anchors: [{ point: "CENTER", relativeTo: null, relativePoint: "CENTER", x: 0, y: 0 }],
  shown: true,
  visible: true,
  alpha: 1,
  effectiveScale: 1,
  strata: "MEDIUM",
  level: 1,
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

describe("contracts", () => {
  it("accepts a layout report", () => {
    const report = {
      schemaVersion: 1,
      addon: "Example",
      story: "default",
      clientBuild: null,
      snapshot: { screen: { width: 1365.33, height: 768 }, nodes: [node] },
      overlaps: [],
      clipped: [],
      unresolved: [],
      errors: [{ message: "attempt to call a nil value", file: "Example/Core.lua", line: 12, call: "C_Item.GetItemInfo", stack: null, phase: "load" }],
      notModelled: [{ what: "<Animations>", file: "Example/Frames.xml", line: 9, count: 3 }],
    };
    expect(LayoutReportSchema.parse(report)).toEqual(report);
  });

  it("accepts a recording with an unmeasured frame", () => {
    const recording = {
      schemaVersion: 1,
      addon: "Example",
      story: "default",
      clientBuild: "1.60.1.70959",
      interfaceVersion: 16001,
      screen: { width: 1365.33, height: 768 },
      uiScale: 1,
      frames: [
        { path: "ExampleFrame", objectType: "Frame", rect: node.rect, shown: true },
        { path: "ExampleFrame.1", objectType: "FontString", rect: null, shown: true },
      ],
    };
    expect(RecordingSchema.parse(recording)).toEqual(recording);
  });

  it("rejects a report with an unknown anchor point", () => {
    const bad = { ...node, anchors: [{ point: "MIDDLE", relativeTo: null, relativePoint: "CENTER", x: 0, y: 0 }] };
    expect(() => LayoutReportSchema.shape.snapshot.shape.nodes.parse([bad])).toThrow();
  });
});
