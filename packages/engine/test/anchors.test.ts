import { DEFAULT_SCREEN, FrameSnapshotSchema } from "@wow-storybook/contracts";
import { beforeEach, describe, expect, it } from "vitest";
import { FrameSystem, WidgetError, fakeTextMeasurer, type RectResult } from "../src/frames/index.ts";

let system: FrameSystem;

beforeEach(() => {
  system = new FrameSystem(fakeTextMeasurer);
});

function expectRect(actual: RectResult | null, expected: RectResult) {
  expect(actual).toEqual(expected.map((value) => expect.closeTo(value, 6)));
}

describe("anchor solver", () => {
  it("UIParent fills the screen", () => {
    expectRect(system.UIParent.GetRect(), [0, 0, DEFAULT_SCREEN.width, DEFAULT_SCREEN.height]);
  });

  it("derives size from two opposing anchors, overriding the explicit size", () => {
    const frame = system.CreateFrame("Frame", null, system.UIParent);
    frame.SetSize(10, 10);
    frame.SetPoint("TOPLEFT", 100, -50);
    frame.SetPoint("BOTTOMRIGHT", -200, 30);
    expectRect(frame.GetRect(), [100, 30, DEFAULT_SCREEN.width - 300, 768 - 80]);
    expect(frame.GetWidth()).toBeCloseTo(DEFAULT_SCREEN.width - 300);
  });

  it("positions a single anchor with the explicit size", () => {
    const frame = system.CreateFrame("Frame", null, system.UIParent);
    frame.SetSize(200, 100);
    frame.SetPoint("CENTER");
    expectRect(frame.GetRect(), [DEFAULT_SCREEN.width / 2 - 100, 334, 200, 100]);
    expect(frame.GetCenter()?.[1]).toBeCloseTo(384);
  });

  it("derives one dimension from anchors and takes the other from the size", () => {
    const frame = system.CreateFrame("Frame", null, system.UIParent);
    frame.SetHeight(40);
    frame.SetPoint("TOPLEFT", 10, -10);
    frame.SetPoint("TOPRIGHT", -10, -10);
    expectRect(frame.GetRect(), [10, 768 - 50, DEFAULT_SCREEN.width - 20, 40]);
  });

  it("anchors to a sibling", () => {
    const a = system.CreateFrame("Frame", "A", system.UIParent);
    a.SetSize(100, 50);
    a.SetPoint("TOPLEFT", 20, -20);
    const b = system.CreateFrame("Frame", "B", system.UIParent);
    b.SetSize(80, 30);
    b.SetPoint("TOPLEFT", a, "BOTTOMLEFT", 0, -5);
    expectRect(b.GetRect(), [20, 768 - 20 - 50 - 5 - 30, 80, 30]);
    const c = system.CreateFrame("Frame", null, system.UIParent);
    c.SetSize(10, 10);
    c.SetPoint("LEFT", "A", "RIGHT", 4, 0);
    expectRect(c.GetRect(), [124, 768 - 20 - 25 - 5, 10, 10]);
  });

  it("defaults relativeTo to the parent and relativePoint to the same point", () => {
    const parent = system.CreateFrame("Frame", null, system.UIParent);
    parent.SetSize(300, 200);
    parent.SetPoint("BOTTOMLEFT", 50, 60);
    const child = system.CreateFrame("Frame", null, parent);
    child.SetSize(20, 20);
    child.SetPoint("TOPRIGHT", -5, -5);
    expect(child.GetPoint()).toEqual(["TOPRIGHT", parent, "TOPRIGHT", -5, -5]);
    expectRect(child.GetRect(), [50 + 300 - 25, 60 + 200 - 25, 20, 20]);
    child.SetPoint("BOTTOM", parent);
    expect(child.GetPoint(2)).toEqual(["BOTTOM", parent, "BOTTOM", 0, 0]);
  });

  it("anchors a parentless frame to the screen", () => {
    const frame = system.CreateFrame("Frame");
    frame.SetSize(10, 10);
    frame.SetPoint("TOPRIGHT");
    expect(frame.GetPoint()).toEqual(["TOPRIGHT", null, "TOPRIGHT", 0, 0]);
    expectRect(frame.GetRect(), [DEFAULT_SCREEN.width - 10, 758, 10, 10]);
  });

  it("parses (point, relativeTo, x, y) with the same relative point", () => {
    const frame = system.CreateFrame("Frame", null, system.UIParent);
    frame.SetPoint("bottomleft", system.UIParent, 7, 8);
    expect(frame.GetPoint()).toEqual(["BOTTOMLEFT", system.UIParent, "BOTTOMLEFT", 7, 8]);
  });

  it("accepts nil in every optional SetPoint position", () => {
    const parent = system.CreateFrame("Frame", null, system.UIParent);
    parent.SetSize(200, 100);
    parent.SetPoint("BOTTOMLEFT", 100, 100);
    const other = system.CreateFrame("Frame", null, system.UIParent);
    const frame = system.CreateFrame("Frame", null, parent);
    frame.SetSize(10, 10);
    frame.SetPoint("TOPLEFT", undefined, undefined, 5, -5);
    expect(frame.GetPoint()).toEqual(["TOPLEFT", parent, "TOPLEFT", 5, -5]);
    expectRect(frame.GetRect(), [105, 185, 10, 10]);
    const forms: [unknown[], unknown[]][] = [
      [[null, null, 5, -5], [parent, "TOPLEFT", 5, -5]],
      [[undefined, "BOTTOMLEFT", 5, -5], [parent, "BOTTOMLEFT", 5, -5]],
      [[undefined, 5, -5], [parent, "TOPLEFT", 5, -5]],
      [[other, undefined, 5, -5], [other, "TOPLEFT", 5, -5]],
      [[other, "BOTTOMLEFT", undefined, -5], [other, "BOTTOMLEFT", 0, -5]],
      [[other, "BOTTOMLEFT", 5, undefined], [other, "BOTTOMLEFT", 5, 0]],
      [[undefined, undefined, undefined, undefined], [parent, "TOPLEFT", 0, 0]],
      [[undefined], [parent, "TOPLEFT", 0, 0]],
      [[other, undefined], [other, "TOPLEFT", 0, 0]],
      [[undefined, -3], [parent, "TOPLEFT", -3, 0]],
    ];
    for (const [args, expected] of forms) {
      frame.SetPoint("TOPLEFT", ...args);
      expect(frame.GetPoint()).toEqual(["TOPLEFT", ...expected]);
    }
  });

  it("lets the anchor set first decide an edge two anchors share", () => {
    const frame = system.CreateFrame("Frame", null, system.UIParent);
    frame.SetSize(10, 10);
    frame.SetPoint("TOPLEFT", 10, -10);
    frame.SetPoint("BOTTOMLEFT", 30, 20);
    expectRect(frame.GetRect(), [10, 20, 10, 768 - 30]);
  });

  it("replaces an anchor set twice on the same point and keeps its order", () => {
    const frame = system.CreateFrame("Frame", null, system.UIParent);
    frame.SetPoint("TOPLEFT", 1, 1);
    frame.SetPoint("BOTTOMRIGHT");
    frame.SetPoint("TOPLEFT", 2, 2);
    expect(frame.GetNumPoints()).toBe(2);
    expect(frame.GetPoint(1)).toEqual(["TOPLEFT", system.UIParent, "TOPLEFT", 2, 2]);
    frame.ClearAllPoints();
    expect(frame.GetNumPoints()).toBe(0);
    expect(frame.GetPoint()).toBeNull();
  });

  it("SetAllPoints copies the target's rect", () => {
    const target = system.CreateFrame("Frame", null, system.UIParent);
    target.SetSize(40, 30);
    target.SetPoint("CENTER", 100, 0);
    const overlay = system.CreateFrame("Frame", null, system.UIParent);
    overlay.SetAllPoints(target);
    expect(overlay.GetRect()).toEqual(target.GetRect());
  });

  it("scales offsets and sizes by the effective scale and reports values in the object's own scale", () => {
    const parent = system.CreateFrame("Frame", null, system.UIParent);
    parent.SetScale(2);
    parent.SetSize(100, 50);
    parent.SetPoint("BOTTOMLEFT", 10, 20);
    expect(parent.GetEffectiveScale()).toBe(2);
    expectRect(parent.GetRect(), [10, 20, 100, 50]);
    expect(system.snapshot().nodes.find((node) => node.id === parent.id)?.rect).toEqual({
      left: 20,
      bottom: 40,
      width: 200,
      height: 100,
    });

    const other = system.CreateFrame("Frame", null, system.UIParent);
    other.SetScale(0.5);
    other.SetSize(40, 40);
    other.SetPoint("BOTTOMLEFT", parent, "BOTTOMRIGHT", 10, 0);
    expectRect(other.GetRect(), [(220 + 5) / 0.5, 40 / 0.5, 40, 40]);
    expect(other.GetEffectiveScale()).toBe(0.5);
  });

  it("gives a child of a hidden parent a rect while it is not visible", () => {
    const parent = system.CreateFrame("Frame", null, system.UIParent);
    parent.SetSize(100, 100);
    parent.SetPoint("CENTER");
    parent.Hide();
    const sibling = system.CreateFrame("Frame", null, system.UIParent);
    sibling.SetSize(50, 50);
    sibling.SetPoint("TOPLEFT");
    const child = system.CreateFrame("Frame", null, parent);
    child.SetAllPoints(sibling);
    expect(child.IsShown()).toBe(true);
    expect(child.IsVisible()).toBe(false);
    expectRect(child.GetRect(), [0, 718, 50, 50]);
    parent.Show();
    expect(child.IsVisible()).toBe(true);
  });

  it("rejects a circular anchor and keeps the previous anchors", () => {
    const a = system.CreateFrame("Frame", "CycleA", system.UIParent);
    const b = system.CreateFrame("Frame", "CycleB", system.UIParent);
    const c = system.CreateFrame("Frame", "CycleC", system.UIParent);
    a.SetPoint("TOPLEFT", b, "BOTTOMLEFT");
    b.SetPoint("TOPLEFT", c, "BOTTOMLEFT");
    c.SetPoint("CENTER", 0, 0);
    expect(() => c.SetPoint("TOPLEFT", a, "BOTTOMLEFT")).toThrow(
      new WidgetError(
        "Action[SetPoint] failed because[Cannot anchor to a region dependent on it]: attempted from: CycleC:SetPoint.",
      ),
    );
    expect(() => c.SetAllPoints(a)).toThrow(/Cannot anchor to a region dependent on it/);
    expect(() => a.SetPoint("TOP", a)).toThrow(/Cannot anchor to itself/);
    expect(c.GetNumPoints()).toBe(1);
    expect(c.GetPoint()).toEqual(["CENTER", system.UIParent, "CENTER", 0, 0]);
  });

  it("rejects anchoring a parent to a child anchored to it", () => {
    const parent = system.CreateFrame("Frame", null, system.UIParent);
    const child = system.CreateFrame("Frame", null, parent);
    child.SetAllPoints();
    expect(() => parent.SetPoint("CENTER", child)).toThrow(WidgetError);
  });

  it("gives no rect without anchors or when an anchor target has none", () => {
    const frame = system.CreateFrame("Frame", null, system.UIParent);
    frame.SetSize(30, 20);
    expect(frame.GetRect()).toBeNull();
    expect(frame.GetLeft()).toBeNull();
    expect(frame.GetCenter()).toBeNull();
    expect(frame.GetWidth()).toBe(30);
    const dependant = system.CreateFrame("Frame", null, system.UIParent);
    dependant.SetSize(5, 5);
    dependant.SetPoint("TOPLEFT", frame, "BOTTOMLEFT");
    expect(dependant.GetRect()).toBeNull();
    const node = system.snapshot().nodes.find((candidate) => candidate.id === dependant.id);
    expect(node?.rect).toBeNull();
  });

  it("re-solves dependants when an upstream frame moves, resizes or rescales", () => {
    const a = system.CreateFrame("Frame", null, system.UIParent);
    a.SetSize(100, 100);
    a.SetPoint("BOTTOMLEFT", 0, 0);
    const b = system.CreateFrame("Frame", null, system.UIParent);
    b.SetSize(10, 10);
    b.SetPoint("BOTTOMLEFT", a, "TOPRIGHT");
    const c = system.CreateFrame("Frame", null, system.UIParent);
    c.SetSize(10, 10);
    c.SetPoint("BOTTOMLEFT", b, "TOPRIGHT");
    expectRect(c.GetRect(), [110, 110, 10, 10]);
    a.SetPoint("BOTTOMLEFT", 50, 0);
    expectRect(c.GetRect(), [160, 110, 10, 10]);
    a.SetHeight(200);
    expectRect(c.GetRect(), [160, 210, 10, 10]);
    a.SetScale(2);
    expectRect(c.GetRect(), [100 + 200 + 10, 400 + 10, 10, 10]);
  });

  it("emits a snapshot with parents before children that validates against the contract", () => {
    const outer = system.CreateFrame("Button", "Outer", system.UIParent);
    outer.SetSize(100, 40);
    outer.SetPoint("CENTER");
    const inner = system.CreateFrame("Frame", null, outer);
    inner.SetAllPoints();
    const texture = inner.CreateTexture(null, "BACKGROUND", -1);
    texture.SetAllPoints();
    texture.SetTexture("Interface\\Buttons\\WHITE8X8");
    texture.SetVertexColor(1, 0, 0);
    const label = outer.CreateFontString(null, "OVERLAY");
    label.SetFont("Fonts\\FRIZQT__.TTF", 12);
    label.SetText("Go");
    label.SetPoint("CENTER");
    outer.SetParent(system.UIParent);

    const snapshot = system.snapshot();
    expect(FrameSnapshotSchema.safeParse(snapshot).success).toBe(true);
    const seen = new Set<number>();
    for (const node of snapshot.nodes) {
      if (node.parentId !== null) expect(seen.has(node.parentId)).toBe(true);
      seen.add(node.id);
    }
    expect(snapshot.screen).toEqual({ width: DEFAULT_SCREEN.width, height: DEFAULT_SCREEN.height });
    const textureNode = snapshot.nodes.find((node) => node.id === texture.id);
    expect(textureNode).toMatchObject({
      objectType: "Texture",
      drawLayer: "BACKGROUND",
      subLevel: -1,
      texture: "Interface\\Buttons\\WHITE8X8",
      atlas: null,
      colorTexture: null,
      texCoords: [0, 0, 0, 1, 1, 0, 1, 1],
      line: null,
      vertexColor: { r: 1, g: 0, b: 0, a: 1 },
      strata: null,
    });
    expect(snapshot.nodes.find((node) => node.id === label.id)).toMatchObject({
      objectType: "FontString",
      text: "Go",
      font: "Fonts\\FRIZQT__.TTF",
      fontHeight: 12,
      fontFlags: "",
      stringWidth: 12,
      stringHeight: 12,
      rect: { width: 12, height: 12 },
    });
    expect(textureNode).toMatchObject({ font: null, fontFlags: null, stringWidth: null, stringHeight: null });
    expect(snapshot.nodes.find((node) => node.id === outer.id)).toMatchObject({
      name: "Outer",
      objectType: "Button",
      strata: "MEDIUM",
      level: 1,
      mouseEnabled: true,
      anchors: [{ point: "CENTER", relativeTo: system.UIParent.id, relativePoint: "CENTER", x: 0, y: 0 }],
    });
  });
});

describe("argument errors", () => {
  it("SetHeight with a non-number throws the typed error", () => {
    const frame = system.CreateFrame("Frame", "Sized", system.UIParent);
    expect(() => frame.SetHeight(undefined)).toThrow(new WidgetError("Usage: Sized:SetHeight(height)"));
    expect(() => frame.SetHeight("tall")).toThrow(WidgetError);
    frame.SetHeight("12");
    expect(frame.GetHeight()).toBe(12);
  });

  it("rejects an unknown anchor point and keeps the old anchors", () => {
    const frame = system.CreateFrame("Frame", null, system.UIParent);
    frame.SetPoint("TOP");
    expect(() => frame.SetPoint("MIDDLE")).toThrow(new WidgetError("<unnamed>:SetPoint(): Invalid region point MIDDLE"));
    expect(() => frame.SetPoint("TOP", system.UIParent, "UP")).toThrow(WidgetError);
    expect(() => frame.SetPoint("TOP", "NoSuchFrame")).toThrow(WidgetError);
    expect(frame.GetNumPoints()).toBe(1);
  });

  it("rejects a non-positive scale", () => {
    const frame = system.CreateFrame("Frame", null, system.UIParent);
    expect(() => frame.SetScale(0)).toThrow(WidgetError);
    expect(frame.GetScale()).toBe(1);
  });
});
