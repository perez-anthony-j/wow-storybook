import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_SCREEN, type Atlas } from "@wow-storybook/contracts";
import { FrameSystem, ScrollFrame, WidgetError, fakeTextMeasurer, type TextureInfo } from "../src/frames/index.ts";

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

  it("re-levels a child on SetParent unless its level is fixed", () => {
    const q = system.CreateFrame("Frame", null, system.UIParent);
    q.SetFrameLevel(20);
    const child = system.CreateFrame("Frame", null, system.UIParent);
    const grandchild = system.CreateFrame("Frame", null, child);
    child.SetFrameLevel(3);
    expect(grandchild.GetFrameLevel()).toBe(4);
    child.SetParent(q);
    expect([child.GetFrameLevel(), grandchild.GetFrameLevel()]).toEqual([21, 22]);
    const fixed = system.CreateFrame("Frame", null, system.UIParent);
    fixed.SetFrameLevel(3);
    fixed.SetFixedFrameLevel(true);
    expect(fixed.IsFixedFrameLevel()).toBe(true);
    fixed.SetParent(q);
    expect(fixed.GetFrameLevel()).toBe(3);
    q.SetFrameLevel(30);
    expect([child.GetFrameLevel(), grandchild.GetFrameLevel(), fixed.GetFrameLevel()]).toEqual([31, 32, 3]);
  });

  it("carries a parent's strata to children unless their strata is fixed", () => {
    const parent = system.CreateFrame("Frame", null, system.UIParent);
    const child = system.CreateFrame("Frame", null, parent);
    const grandchild = system.CreateFrame("Frame", null, child);
    child.SetFrameStrata("HIGH");
    expect(grandchild.GetFrameStrata()).toBe("HIGH");
    parent.SetFrameStrata("LOW");
    expect([child.GetFrameStrata(), grandchild.GetFrameStrata()]).toEqual(["LOW", "LOW"]);
    child.SetFrameStrata("DIALOG");
    child.SetFixedFrameStrata(true);
    expect(child.IsFixedFrameStrata()).toBe(true);
    parent.SetFrameStrata("BACKGROUND");
    expect([parent.GetFrameStrata(), child.GetFrameStrata(), grandchild.GetFrameStrata()]).toEqual(["BACKGROUND", "DIALOG", "DIALOG"]);
    const other = system.CreateFrame("Frame", null, system.UIParent);
    other.SetFrameStrata("TOOLTIP");
    child.SetParent(other);
    expect(child.GetFrameStrata()).toBe("DIALOG");
    child.SetFixedFrameStrata(false);
    child.SetParent(parent);
    expect([child.GetFrameStrata(), grandchild.GetFrameStrata()]).toEqual(["BACKGROUND", "BACKGROUND"]);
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

  const SHEET: Atlas = {
    file: 4614134,
    sheetWidth: 64,
    sheetHeight: 32,
    left: 16,
    right: 40,
    top: 8,
    bottom: 20,
    width: 24,
    height: 12,
    rawWidth: 24,
    rawHeight: 12,
    tilesHorizontally: false,
    tilesVertically: false,
  };

  it("sizes a texture to its atlas with useAtlasSize when the size is known", () => {
    const textures: TextureInfo = {
      textureInfo: () => null,
      atlas: (name) => (name === "x" ? SHEET : null),
    };
    system = new FrameSystem(fakeTextMeasurer, DEFAULT_SCREEN, textures);
    const texture = system.UIParent.CreateTexture();
    texture.SetAtlas("x", true);
    texture.SetPoint("CENTER");
    expect(texture.GetRect()).toEqual([DEFAULT_SCREEN.width / 2 - 12, 378, 24, 12]);
    const plain = system.UIParent.CreateTexture();
    plain.SetAtlas("x");
    plain.SetPoint("CENTER");
    expect(plain.GetSize()).toEqual([0, 0]);
    const unknown = system.UIParent.CreateTexture();
    unknown.SetSize(5, 6);
    unknown.SetAtlas("y", true);
    expect(unknown.GetSize()).toEqual([5, 6]);
  });

  it("draws a known atlas from its sheet's file with the atlas rectangle as tex coords, and an unknown one as a name only", () => {
    system = new FrameSystem(fakeTextMeasurer, DEFAULT_SCREEN, { textureInfo: () => null, atlas: (name) => (name === "Checkbox-Minimal" ? SHEET : null) });
    const texture = system.UIParent.CreateTexture();
    texture.SetAtlas("Checkbox-Minimal");
    expect(texture.GetAtlas()).toBe("Checkbox-Minimal");
    expect(texture.GetTexture()).toBe(4614134);
    expect(texture.GetTexCoord()).toEqual([0.25, 0.25, 0.25, 0.625, 0.625, 0.25, 0.625, 0.625]);
    expect(texture.snapshotNode()).toMatchObject({ texture: "4614134", atlas: "Checkbox-Minimal", texCoords: [0.25, 0.25, 0.25, 0.625, 0.625, 0.25, 0.625, 0.625] });
    texture.SetTexture("Interface\\Buttons\\WHITE8X8");
    expect(texture.snapshotNode()).toMatchObject({ texture: "Interface\\Buttons\\WHITE8X8", atlas: null, texCoords: [0.25, 0.25, 0.25, 0.625, 0.625, 0.25, 0.625, 0.625] });
    const unknown = system.UIParent.CreateTexture();
    unknown.SetAtlas("missing");
    expect(unknown.snapshotNode()).toMatchObject({ texture: null, atlas: "missing" });
  });

  it("snapshots the tiling, wrap, blend, desaturation and rotation of a texture only where they differ from the client default", () => {
    const texture = system.UIParent.CreateTexture();
    texture.SetTexture("Interface\\Buttons\\WHITE8X8");
    const node = texture.snapshotNode();
    for (const field of ["horizTile", "vertTile", "horizWrap", "vertWrap", "blendMode", "desaturation", "rotation"]) expect(node).not.toHaveProperty(field);
    texture.SetTexture("Interface\\Buttons\\WHITE8X8", "REPEAT", "MIRROR");
    texture.SetHorizTile(true);
    texture.SetVertTile(true);
    texture.SetBlendMode("ADD");
    texture.SetDesaturation(0.5);
    texture.SetRotation(1.5);
    expect(texture.snapshotNode()).toMatchObject({
      horizTile: true,
      vertTile: true,
      horizWrap: "REPEAT",
      vertWrap: "MIRROR",
      blendMode: "ADD",
      desaturation: 0.5,
      rotation: 1.5,
    });
  });

  it("gives an unsized file texture the file's native size on each unanchored axis", () => {
    const textures: TextureInfo = {
      textureInfo: (kind, name) => (kind === "file" && name === "Interface\\Icons\\Bolt" ? { width: 64, height: 32 } : null),
      atlas: () => null,
    };
    system = new FrameSystem(fakeTextMeasurer, DEFAULT_SCREEN, textures);
    const texture = system.UIParent.CreateTexture();
    texture.SetTexture("Interface\\Icons\\Bolt");
    texture.SetPoint("BOTTOMLEFT", 10, 20);
    expect(texture.GetRect()).toEqual([10, 20, 64, 32]);
    texture.SetPoint("BOTTOMRIGHT", system.UIParent, "BOTTOMLEFT", 110, 20);
    expect(texture.GetRect()).toEqual([10, 20, 100, 32]);
    texture.SetHeight(8);
    expect(texture.GetRect()).toEqual([10, 20, 100, 8]);
    const other = system.UIParent.CreateTexture();
    other.SetTexture("Interface\\Icons\\Other");
    other.SetPoint("BOTTOMLEFT");
    expect(other.GetRect()).toEqual([0, 0, 0, 0]);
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
    line.SetThickness(0);
    expect(line.GetRect()).toEqual([10, 10, 90, 50]);
    const follower = system.CreateFrame("Frame", null, system.UIParent);
    follower.SetPoint("CENTER", line);
    expect(() => line.SetStartPoint("TOPLEFT", follower)).toThrow(WidgetError);
  });

  it("widens a horizontal or vertical line's rect by its thickness", () => {
    const frame = system.CreateFrame("Frame", null, system.UIParent);
    frame.SetSize(100, 50);
    frame.SetPoint("BOTTOMLEFT", 10, 10);
    const line = frame.CreateLine();
    line.SetThickness(4);
    line.SetStartPoint("LEFT", frame);
    line.SetEndPoint("RIGHT", frame);
    expect(line.GetRect()).toEqual([10, 33, 100, 4]);
    line.SetEndPoint("BOTTOMLEFT", frame);
    line.SetStartPoint("TOPLEFT", frame);
    expect(line.GetRect()).toEqual([8, 10, 4, 50]);
    line.SetStartPoint("BOTTOMLEFT", frame, 30, 0);
    line.SetEndPoint("BOTTOMLEFT", frame, 0, 40);
    expect(line.GetRect()).toEqual([8.4, 8.8, 33.2, 42.4]);
    frame.SetScale(2);
    line.SetStartPoint("LEFT", frame);
    line.SetEndPoint("RIGHT", frame);
    expect(system.snapshot().nodes.find((node) => node.id === line.id)?.rect).toEqual({ left: 20, bottom: 66, width: 200, height: 8 });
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

describe("scroll frames", () => {
  function scrollSetup() {
    const scroll = system.CreateFrame("ScrollFrame", "Scroll", system.UIParent);
    if (!(scroll instanceof ScrollFrame)) throw new Error("expected a ScrollFrame");
    scroll.SetSize(100, 50);
    scroll.SetPoint("BOTTOMLEFT", 20, 30);
    const content = system.CreateFrame("Frame", null, system.UIParent);
    content.SetSize(300, 200);
    content.SetPoint("CENTER");
    return { scroll, content };
  }

  it("places the scroll child at its top-left, offset by the scroll values, whatever its anchors", () => {
    const { scroll, content } = scrollSetup();
    scroll.SetScrollChild(content);
    expect(scroll.GetScrollChild()).toBe(content);
    expect(content.GetParent()).toBe(scroll);
    expect(content.GetRect()).toEqual([20, 80 - 200, 300, 200]);
    scroll.SetVerticalScroll(40);
    scroll.SetHorizontalScroll(15);
    expect([scroll.GetHorizontalScroll(), scroll.GetVerticalScroll()]).toEqual([15, 40]);
    expect(content.GetRect()).toEqual([5, 120 - 200, 300, 200]);
    scroll.SetPoint("BOTTOMLEFT", 0, 0);
    scroll.UpdateScrollChildRect();
    expect(content.GetRect()).toEqual([-15, 90 - 200, 300, 200]);
  });

  it("reports the scroll range and clips its children", () => {
    const { scroll, content } = scrollSetup();
    expect([scroll.GetHorizontalScrollRange(), scroll.GetVerticalScrollRange()]).toEqual([0, 0]);
    scroll.SetScrollChild(content);
    expect([scroll.GetHorizontalScrollRange(), scroll.GetVerticalScrollRange()]).toEqual([200, 150]);
    content.SetSize(40, 20);
    expect([scroll.GetHorizontalScrollRange(), scroll.GetVerticalScrollRange()]).toEqual([0, 0]);
    expect(scroll.DoesClipChildren()).toBe(true);
    expect(scroll.snapshotNode().clipsChildren).toBe(true);
  });

  it("releases the previous scroll child and refuses a child the scroll frame is anchored to", () => {
    const { scroll, content } = scrollSetup();
    scroll.SetScrollChild(content);
    const next = system.CreateFrame("Frame", null, scroll);
    next.SetSize(10, 10);
    scroll.SetScrollChild(next);
    expect(content.GetRect()).toEqual([DEFAULT_SCREEN.width / 2 - 150, 384 - 100, 300, 200]);
    expect(next.GetRect()).toEqual([20, 70, 10, 10]);
    const anchor = system.CreateFrame("Frame", null, system.UIParent);
    anchor.SetSize(10, 10);
    anchor.SetPoint("CENTER");
    scroll.SetPoint("TOPLEFT", anchor);
    expect(() => scroll.SetScrollChild(anchor)).toThrow(/Cannot anchor to a region dependent on it/);
    expect(anchor.GetParent()).toBe(system.UIParent);
    expect(scroll.GetScrollChild()).toBe(next);
    expect(() => scroll.SetScrollChild(5)).toThrow(new WidgetError("Usage: Scroll:SetScrollChild(child)"));
  });
});
