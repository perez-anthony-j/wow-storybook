import { beforeEach, describe, expect, it } from "vitest";
import { FrameSystem, WidgetError, fakeTextMeasurer } from "../src/frames/index.ts";

let system: FrameSystem;

beforeEach(() => {
  system = new FrameSystem(fakeTextMeasurer);
});

describe("hierarchy", () => {
  it("lists children and regions in creation order and moves them on SetParent", () => {
    const parent = system.CreateFrame("Frame", "Parent", "UIParent");
    const first = system.CreateFrame("Frame", null, parent);
    const second = system.CreateFrame("button", null, parent);
    const texture = parent.CreateTexture();
    const label = parent.CreateFontString();
    expect(parent.GetParent()).toBe(system.UIParent);
    expect(parent.GetChildren()).toEqual([first, second]);
    expect(parent.GetRegions()).toEqual([texture, label]);

    first.SetParent(second);
    expect(parent.GetChildren()).toEqual([second]);
    expect(second.GetChildren()).toEqual([first]);
    texture.SetParent(second);
    expect(parent.GetRegions()).toEqual([label]);
    expect(texture.GetParent()).toBe(second);

    first.SetParent(null);
    expect(first.GetParent()).toBeNull();
    expect(system.rootFrames).toContain(first);
  });

  it("refuses a parent loop", () => {
    const outer = system.CreateFrame("Frame");
    const inner = system.CreateFrame("Frame", null, outer);
    expect(() => outer.SetParent(inner)).toThrow(WidgetError);
    expect(outer.GetParent()).toBeNull();
  });

  it("reports object types", () => {
    const check = system.CreateFrame("CheckButton");
    const texture = check.CreateTexture();
    expect(check.GetObjectType()).toBe("CheckButton");
    expect(check.IsObjectType("Button")).toBe(true);
    expect(check.IsObjectType("frame")).toBe(true);
    expect(check.IsObjectType("Texture")).toBe(false);
    expect(texture.GetObjectType()).toBe("Texture");
    expect(texture.IsObjectType("Region")).toBe(true);
    expect(texture.IsObjectType("Frame")).toBe(false);
    expect(check.CreateLine().GetObjectType()).toBe("Line");
    expect(check.CreateMaskTexture().GetObjectType()).toBe("MaskTexture");
    for (const type of ["EditBox", "ScrollFrame", "Slider", "StatusBar"]) {
      expect(system.CreateFrame(type).GetObjectType()).toBe(type);
    }
  });

  it("rejects unknown frame types and bad parents", () => {
    expect(() => system.CreateFrame("Widget")).toThrow(new WidgetError("CreateFrame: Unknown frame type 'Widget'"));
    expect(() => system.CreateFrame("Frame", null, "Missing")).toThrow(WidgetError);
  });

  it("finds regions by global name", () => {
    const frame = system.CreateFrame("Frame", "Named");
    expect(frame.GetName()).toBe("Named");
    expect(system.findByName("Named")).toBe(frame);
    expect(system.findByName("UIParent")).toBe(system.UIParent);
  });
});

describe("visibility and alpha", () => {
  it("combines shown flags and alpha through the parent chain", () => {
    const parent = system.CreateFrame("Frame", null, system.UIParent);
    const child = system.CreateFrame("Frame", null, parent);
    const texture = child.CreateTexture();
    parent.SetAlpha(0.5);
    child.SetAlpha(2);
    expect(child.GetAlpha()).toBe(1);
    expect(texture.GetEffectiveAlpha()).toBe(0.5);
    child.SetShown(false);
    expect(texture.IsShown()).toBe(true);
    expect(texture.IsVisible()).toBe(false);
  });
});

describe("ordering", () => {
  it("inherits strata and level from the parent until set", () => {
    const parent = system.CreateFrame("Frame", null, system.UIParent);
    const child = system.CreateFrame("Frame", null, parent);
    expect(system.UIParent.GetFrameStrata()).toBe("MEDIUM");
    expect([parent.GetFrameLevel(), child.GetFrameLevel()]).toEqual([1, 2]);
    parent.SetFrameStrata("dialog");
    parent.SetFrameLevel(10);
    expect(child.GetFrameStrata()).toBe("DIALOG");
    expect(child.GetFrameLevel()).toBe(11);
    child.SetFrameStrata("HIGH");
    expect(child.GetFrameStrata()).toBe("HIGH");
    expect(() => child.SetFrameStrata("TOP")).toThrow(WidgetError);
  });

  it("raises a frame above its strata peers", () => {
    const a = system.CreateFrame("Frame", null, system.UIParent);
    const b = system.CreateFrame("Frame", null, system.UIParent);
    b.SetFrameLevel(7);
    a.Raise();
    expect(a.GetFrameLevel()).toBe(8);
    a.Lower();
    expect(a.GetFrameLevel()).toBe(0);
  });

  it("defaults draw layers and validates them", () => {
    const frame = system.CreateFrame("Frame");
    const texture = frame.CreateTexture(null, "OVERLAY", 3);
    expect(frame.CreateFontString().GetDrawLayer()).toEqual(["ARTWORK", 0]);
    expect(texture.GetDrawLayer()).toEqual(["OVERLAY", 3]);
    expect(() => texture.SetDrawLayer("FOREGROUND")).toThrow(WidgetError);
    expect(() => texture.SetDrawLayer("BORDER", 8)).toThrow(WidgetError);
  });

  it("stores mouse and clipping flags", () => {
    const frame = system.CreateFrame("Frame");
    expect(frame.IsMouseEnabled()).toBe(false);
    frame.EnableMouse(true);
    frame.SetClipsChildren(true);
    expect(frame.snapshotNode()).toMatchObject({ mouseEnabled: true, clipsChildren: true });
  });
});

describe("textures", () => {
  it("stores file, atlas, colour and tex coords", () => {
    const texture = system.UIParent.CreateTexture();
    texture.SetTexture(136235);
    expect(texture.snapshotNode().texture).toBe("136235");
    texture.SetAtlas("UI-Frame-Bar");
    expect(texture.GetTexture()).toBeNull();
    texture.SetColorTexture(0, 0, 0, 0.5);
    expect(texture.GetAtlas()).toBeNull();
    texture.SetTexCoord(0.1, 0.9, 0.2, 0.8);
    expect(texture.GetTexCoord()).toEqual([0.1, 0.2, 0.1, 0.8, 0.9, 0.2, 0.9, 0.8]);
    expect(() => texture.SetTexCoord(0, 1)).toThrow(WidgetError);
  });

  it("snapshots file, atlas and colour textures into their own field", () => {
    const texture = system.UIParent.CreateTexture();
    texture.SetTexture("Interface\\Buttons\\WHITE8X8");
    expect(texture.snapshotNode()).toMatchObject({ texture: "Interface\\Buttons\\WHITE8X8", atlas: null, colorTexture: null });
    texture.SetAtlas("UI-Frame-Bar");
    expect(texture.snapshotNode()).toMatchObject({ texture: null, atlas: "UI-Frame-Bar", colorTexture: null });
    texture.SetColorTexture(0.25, 0.5, 0.75, 0.5);
    expect(texture.snapshotNode()).toMatchObject({ texture: null, atlas: null, colorTexture: { r: 0.25, g: 0.5, b: 0.75, a: 0.5 } });
    texture.SetTexture("Interface\\Buttons\\WHITE8X8");
    expect(texture.snapshotNode()).toMatchObject({ atlas: null, colorTexture: null });
  });

  it("snapshots tex coords as eight values", () => {
    const texture = system.UIParent.CreateTexture();
    expect(texture.snapshotNode().texCoords).toEqual([0, 0, 0, 1, 1, 0, 1, 1]);
    texture.SetTexCoord(0.1, 0.9, 0.2, 0.8);
    expect(texture.snapshotNode().texCoords).toEqual([0.1, 0.2, 0.1, 0.8, 0.9, 0.2, 0.9, 0.8]);
    texture.SetTexCoord(0, 1, 1, 0, 0, 0, 1, 1);
    expect(texture.snapshotNode().texCoords).toEqual([0, 1, 1, 0, 0, 0, 1, 1]);
  });

  it("follows the parent's effective scale", () => {
    const frame = system.CreateFrame("Frame", null, system.UIParent);
    frame.SetScale(2);
    frame.SetSize(10, 10);
    frame.SetPoint("BOTTOMLEFT");
    const texture = frame.CreateTexture();
    texture.SetSize(5, 5);
    texture.SetPoint("TOPRIGHT");
    expect(texture.GetEffectiveScale()).toBe(2);
    expect(texture.GetRect()).toEqual([5, 5, 5, 5]);
  });

  it("solves a line from its endpoints", () => {
    const frame = system.CreateFrame("Frame", null, system.UIParent);
    frame.SetSize(100, 50);
    frame.SetPoint("BOTTOMLEFT", 10, 10);
    const line = frame.CreateLine();
    expect(line.GetRect()).toBeNull();
    line.SetStartPoint("TOPLEFT", frame);
    line.SetEndPoint("BOTTOMRIGHT", frame, -10, 0);
    expect(line.GetRect()).toEqual([10, 10, 90, 50]);
    const follower = system.CreateFrame("Frame", null, system.UIParent);
    follower.SetPoint("CENTER", line);
    expect(() => line.SetStartPoint("TOPLEFT", follower)).toThrow(WidgetError);
  });

  it("snapshots a line's endpoints and thickness", () => {
    const frame = system.CreateFrame("Frame", null, system.UIParent);
    frame.SetSize(100, 50);
    frame.SetPoint("BOTTOMLEFT", 10, 10);
    const line = frame.CreateLine();
    expect(line.snapshotNode().line).toBeNull();
    line.SetStartPoint("TOPLEFT", frame);
    line.SetEndPoint("BOTTOMRIGHT", frame, -10, 0);
    line.SetThickness(3);
    expect(line.snapshotNode().line).toEqual({ start: { x: 10, y: 60 }, end: { x: 100, y: 10 }, thickness: 3 });
    expect(frame.snapshotNode().line).toBeNull();
  });
});
