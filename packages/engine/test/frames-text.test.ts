import { beforeEach, describe, expect, it } from "vitest";
import { FontString, FrameSystem, WidgetError, fakeTextMeasurer } from "../src/frames/index.ts";

let system: FrameSystem;

function fontString(text: string): FontString {
  const label = system.UIParent.CreateFontString("Label");
  label.SetFont("Fonts\\FRIZQT__.TTF", 10);
  label.SetText(text);
  return label;
}

beforeEach(() => {
  system = new FrameSystem(fakeTextMeasurer);
});

describe("FontString sizing", () => {
  it("takes the width and height of its text when unsized", () => {
    const label = fontString("Hello");
    expect(label.GetSize()).toEqual([25, 10]);
    label.SetPoint("BOTTOMLEFT", 10, 10);
    expect(label.GetRect()).toEqual([10, 10, 25, 10]);
    label.SetText("ab\ncdef");
    expect(label.GetRect()).toEqual([10, 10, 20, 20]);
    label.SetSpacing(2);
    expect(label.GetHeight()).toBe(22);
  });

  it("wraps to an explicit width and takes the wrapped height", () => {
    const label = fontString("aaaa bbbb cccc");
    label.SetWidth(50);
    label.SetPoint("TOPLEFT");
    expect(label.GetWidth()).toBe(50);
    expect(label.GetHeight()).toBe(20);
    expect(label.GetNumLines()).toBe(2);
    expect(label.GetStringWidth()).toBe(45);
    expect(label.GetStringHeight()).toBe(20);
    expect(label.GetUnboundedStringWidth()).toBe(70);
  });

  it("wraps to a width derived from two anchors", () => {
    const box = system.CreateFrame("Frame", null, system.UIParent);
    box.SetSize(50, 200);
    box.SetPoint("CENTER");
    const label = fontString("aaaa bbbb cccc");
    label.SetPoint("TOPLEFT", box);
    label.SetPoint("TOPRIGHT", box);
    expect(label.GetSize()).toEqual([50, 20]);
  });

  it("keeps one line with word wrap off and limits lines with SetMaxLines", () => {
    const label = fontString("aaaa bbbb cccc");
    label.SetWidth(50);
    label.SetPoint("TOPLEFT");
    label.SetWordWrap(false);
    expect(label.CanWordWrap()).toBe(false);
    expect(label.GetHeight()).toBe(10);
    expect(label.GetStringWidth()).toBe(50);
    label.SetWordWrap(true);
    label.SetText("a b c d");
    label.SetWidth(5);
    expect(label.GetHeight()).toBe(40);
    label.SetMaxLines(2);
    expect(label.GetHeight()).toBe(20);
  });

  it("uses an explicit height over the text height", () => {
    const label = fontString("Hello");
    label.SetHeight(30);
    label.SetPoint("CENTER");
    expect(label.GetSize()).toEqual([25, 30]);
  });

  it("moves dependants when its text changes", () => {
    const label = fontString("ab");
    label.SetPoint("BOTTOMLEFT");
    const after = system.CreateFrame("Frame", null, system.UIParent);
    after.SetSize(5, 5);
    after.SetPoint("LEFT", label, "RIGHT");
    expect(after.GetLeft()).toBe(10);
    label.SetText("abcd");
    expect(after.GetLeft()).toBe(20);
  });

  it("refuses text before a font is set", () => {
    const label = system.UIParent.CreateFontString("Bare");
    expect(() => label.SetText("x")).toThrow(new WidgetError("Bare:SetText(): Font not set"));
  });

  it("stores colour and justification for the snapshot", () => {
    const label = fontString("Hi");
    label.SetTextColor(1, 0.5, 0);
    label.SetJustifyH("left");
    expect(label.GetTextColor()).toEqual([1, 0.5, 0, 1]);
    expect(label.GetJustifyH()).toBe("LEFT");
    expect(() => label.SetJustifyV("SIDEWAYS")).toThrow(WidgetError);
    expect(label.snapshotNode()).toMatchObject({ justifyH: "LEFT", justifyV: "MIDDLE", textColor: { r: 1, g: 0.5, b: 0, a: 1 } });
  });
});
