import { beforeEach, describe, expect, it } from "vitest";
import { FontString, FrameSystem, WidgetError, fakeTextMeasurer, parseMarkup } from "../src/frames/index.ts";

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

  it("is one unit wide and high without text, keeping an explicit width", () => {
    const label = fontString("");
    expect(label.GetSize()).toEqual([1, 1]);
    expect([label.GetStringWidth(), label.GetStringHeight()]).toEqual([0, 0]);
    label.SetWidth(50);
    label.SetPoint("BOTTOMLEFT", 10, 10);
    expect(label.GetRect()).toEqual([10, 10, 50, 1]);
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

describe("escape sequences", () => {
  it("reads every escape the client knows into tokens", () => {
    expect(parseMarkup("|cffFF0000Hi|r a||b|nc\n|Hitem:1|h[S]|h|TPath\\X:16:24:0:0|t|Abar:12|a|Kq1|k|z|")).toEqual([
      { kind: "color", argb: "ffFF0000" },
      { kind: "text", text: "Hi" },
      { kind: "colorEnd" },
      { kind: "text", text: " a|b" },
      { kind: "lineBreak" },
      { kind: "text", text: "c" },
      { kind: "lineBreak" },
      { kind: "linkStart", link: "item:1" },
      { kind: "text", text: "[S]" },
      { kind: "linkEnd" },
      { kind: "texture", path: "Path\\X", height: 16, width: 24 },
      { kind: "atlas", name: "bar", height: 12, width: 0 },
      { kind: "text", text: "q1|z|" },
    ]);
    expect(parseMarkup("|cnothex|Tunclosed")).toEqual([{ kind: "text", text: "|cnothex|Tunclosed" }]);
  });

  it("measures colour codes and link wrappers as zero width", () => {
    const label = fontString("|cffff0000Hi|r");
    label.SetPoint("BOTTOMLEFT");
    expect(label.GetRect()).toEqual([0, 0, 10, 10]);
    expect(label.GetStringWidth()).toBe(10);
    label.SetText("|Hitem:123:0:0|h[Sword]|h");
    expect(label.GetStringWidth()).toBe(35);
    label.SetText("|Kq12|k");
    expect(label.GetStringWidth()).toBe(15);
  });

  it("breaks lines at |n and measures || as one bar", () => {
    const label = fontString("a|nbc");
    expect(label.GetSize()).toEqual([10, 20]);
    expect(label.GetNumLines()).toBe(2);
    label.SetText("a||b");
    expect(label.GetSize()).toEqual([15, 10]);
  });

  it("gives inline textures and atlases their width, else their height, else the font height", () => {
    const widths: [string, number][] = [
      ["|TInterface\\Icons\\Bolt:16:24|t", 24],
      ["|TInterface\\Icons\\Bolt:16|t", 16],
      ["|TInterface\\Icons\\Bolt:16:0|t", 16],
      ["|TInterface\\Icons\\Bolt|t", 10],
      ["|TInterface\\Icons\\Bolt:0:0:2:-1|t", 10],
      ["|Aquest-icon:12:0|a", 12],
      ["|Aquest-icon:0:30|a", 30],
      ["|Aquest-icon|a", 10],
      ["ab|Tp:0:8|tcd", 28],
    ];
    const label = fontString("");
    for (const [text, width] of widths) {
      label.SetText(text);
      expect([text, label.GetUnboundedStringWidth()]).toEqual([text, width]);
    }
  });

  it("wraps text that contains escapes by its rendered width", () => {
    const label = fontString("|cff00ff00aaaa|r |TX:0:20|t bbbb");
    label.SetWidth(30);
    label.SetPoint("TOPLEFT");
    expect(label.GetNumLines()).toBe(3);
    expect(label.GetStringWidth()).toBe(20);
    expect(label.GetHeight()).toBe(30);
  });
});

describe("word wrap", () => {
  it("breaks a word longer than the box mid-word", () => {
    const label = fontString("abcdefghij");
    label.SetWidth(25);
    label.SetPoint("TOPLEFT");
    expect(label.GetNumLines()).toBe(2);
    expect(label.GetHeight()).toBe(20);
    label.SetText("xy abcdefghijkl");
    expect(label.GetNumLines()).toBe(4);
    expect(label.GetStringWidth()).toBe(25);
    expect(label.GetStringHeight()).toBe(40);
    label.SetText("|cff00ff00abc|rdefgh");
    expect(label.GetNumLines()).toBe(2);
    expect(label.GetHeight()).toBe(20);
  });

  it("keeps a single character wider than the box on its own line", () => {
    const label = fontString("ab");
    label.SetWidth(3);
    label.SetPoint("TOPLEFT");
    expect(label.GetNumLines()).toBe(2);
    expect(label.GetStringWidth()).toBe(5);
  });
});

describe("FontString snapshot", () => {
  it("emits the font, flags and rendered text size in screen units", () => {
    const frame = system.CreateFrame("Frame", null, system.UIParent);
    frame.SetScale(2);
    frame.SetSize(50, 50);
    frame.SetPoint("CENTER");
    const label = frame.CreateFontString();
    label.SetFont("Fonts\\ARIALN.TTF", 10, "OUTLINE");
    label.SetText("aaaa bbbb");
    label.SetSize(30, 40);
    label.SetPoint("TOPLEFT");
    expect(label.snapshotNode()).toMatchObject({
      font: "Fonts\\ARIALN.TTF",
      fontHeight: 10,
      fontFlags: "OUTLINE",
      stringWidth: 40,
      stringHeight: 40,
      rect: { width: 60, height: 80 },
    });
    expect(frame.CreateFontString().snapshotNode()).toMatchObject({ font: null, fontFlags: null, stringWidth: 0, stringHeight: 0 });
  });
});
