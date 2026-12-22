import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createLuaRuntime, fakeTextMeasurer, startPreview, type WowLuaRuntime } from "../src/index.ts";
import { memoryFiles } from "./fixtures/files.ts";

let lua: WowLuaRuntime;

beforeEach(async () => {
  lua = await createLuaRuntime();
});

afterEach(() => {
  lua.close();
});

function run(...lines: string[]) {
  return startPreview({
    lua,
    files: memoryFiles({ "MyAddon/MyAddon.toc": "Core.lua", "MyAddon/Core.lua": lines.join("\n") }),
    measurer: fakeTextMeasurer,
    addon: "MyAddon",
    story: null,
  });
}

function runXml(xml: string, ...lines: string[]) {
  return startPreview({
    lua,
    files: memoryFiles({ "MyAddon/MyAddon.toc": "Fonts.xml\nCore.lua", "MyAddon/Fonts.xml": xml, "MyAddon/Core.lua": lines.join("\n") }),
    measurer: fakeTextMeasurer,
    addon: "MyAddon",
    story: null,
  });
}

describe("CreateFont", () => {
  it("creates a named global font object with the font defaults", async () => {
    const session = await run(
      "local font = CreateFont('MyFont')",
      "print(MyFont == font, font:GetName(), font:GetObjectType(), font:IsObjectType('Font'), font:IsForbidden())",
      "print(font:GetFont())",
      "print(font:GetTextColor())",
      "print(font:GetShadowColor())",
      "print(font:GetShadowOffset())",
      "print(font:GetJustifyH(), font:GetJustifyV(), font:GetSpacing(), font:GetFontObject())",
    );
    expect(session.printed).toEqual(["true MyFont Font true false", "nil", "1 1 1 1", "0 0 0 0", "0 0", "CENTER MIDDLE 0 nil"]);
    expect(session.result().errors).toEqual([]);
  });

  it("stores the font, colours, shadow, justification and spacing", async () => {
    const session = await run(
      "local font = CreateFont('MyFont')",
      "print(font:SetFont('Fonts\\\\ARIALN.TTF', 14, 'OUTLINE'))",
      "font:SetTextColor(1, 0.5, 0.25)",
      "font:SetShadowColor(0, 0, 0.5, 0.75)",
      "font:SetShadowOffset(1, -2)",
      "font:SetJustifyH('LEFT')",
      "font:SetJustifyV('TOP')",
      "font:SetSpacing(3)",
      "print(font:GetFont())",
      "print(font:GetTextColor())",
      "print(font:GetShadowColor())",
      "print(font:GetShadowOffset())",
      "print(font:GetJustifyH(), font:GetJustifyV(), font:GetSpacing())",
    );
    expect(session.printed).toEqual(["true", "Fonts\\ARIALN.TTF 14 OUTLINE", "1 0.5 0.25 1", "0 0 0.5 0.75", "1 -2", "LEFT TOP 3"]);
  });

  it("rejects bad arguments with the usage message", async () => {
    const session = await run(
      "print(pcall(CreateFont))",
      "local font = CreateFont('MyFont')",
      "print(pcall(font.SetFont, font, 12, 12))",
      "print(pcall(font.SetJustifyH, font, 'MIDDLE'))",
      "print(pcall(font.SetFontObject, font, 'NoSuchFont'))",
      "print(pcall(font.CopyFontObject, font, nil))",
    );
    expect(session.printed[0]).toMatch(/^false\s.*CreateFont/);
    expect(session.printed[1]).toMatch(/^false\s.*SetFont/);
    expect(session.printed[2]).toMatch(/^false\s.*SetJustifyH/);
    expect(session.printed[3]).toMatch(/^false\s.*SetFontObject/);
    expect(session.printed[4]).toMatch(/^false\s.*CopyFontObject/);
  });

  it("follows another font object for what it does not set, by object or global name", async () => {
    const session = await run(
      "local base = CreateFont('Base')",
      "base:SetFont('Fonts\\\\FRIZQT__.TTF', 12, '')",
      "base:SetTextColor(1, 0, 0)",
      "base:SetJustifyH('LEFT')",
      "local child = CreateFont('Child')",
      "child:SetFontObject('Base')",
      "child:SetTextColor(0, 1, 0)",
      "print(child:GetFontObject() == base, child:GetFont())",
      "print(child:GetTextColor())",
      "print(child:GetJustifyH())",
      "base:SetFont('Fonts\\\\ARIALN.TTF', 20, '')",
      "base:SetJustifyH('RIGHT')",
      "print(child:GetFont())",
      "print(child:GetJustifyH())",
      "child:SetFontObject(nil)",
      "print(child:GetFont(), child:GetFontObject())",
    );
    expect(session.printed).toEqual(["true Fonts\\FRIZQT__.TTF 12 ", "0 1 0 1", "LEFT", "Fonts\\ARIALN.TTF 20 ", "RIGHT", "nil nil"]);
  });

  it("rejects a font object that would follow itself", async () => {
    const session = await run(
      "local a, b = CreateFont('A'), CreateFont('B')",
      "b:SetFontObject(a)",
      "print(pcall(a.SetFontObject, a, b))",
      "print(pcall(a.SetFontObject, a, a))",
    );
    expect(session.printed[0]).toMatch(/^false\s.*SetFontObject/);
    expect(session.printed[1]).toMatch(/^false\s.*SetFontObject/);
  });

  it("copies another font object's values and stops following it", async () => {
    const session = await run(
      "local base = CreateFont('Base')",
      "base:SetFont('Fonts\\\\FRIZQT__.TTF', 12, 'OUTLINE')",
      "base:SetTextColor(1, 0, 0)",
      "base:SetShadowOffset(2, 2)",
      "base:SetSpacing(4)",
      "local copy = CreateFont('Copy')",
      "copy:CopyFontObject(base)",
      "base:SetTextColor(0, 0, 1)",
      "print(copy:GetFontObject(), copy:GetFont())",
      "print(copy:GetTextColor())",
      "print(copy:GetShadowOffset())",
      "print(copy:GetSpacing())",
      "copy:CopyFontObject('Base')",
      "print(copy:GetTextColor())",
    );
    expect(session.printed).toEqual(["nil Fonts\\FRIZQT__.TTF 12 OUTLINE", "1 0 0 1", "2 2", "4", "0 0 1 1"]);
  });
});

describe("FontString font objects", () => {
  it("takes its font from a font object and picks up later changes to it", async () => {
    const session = await run(
      "local font = CreateFont('MyFont')",
      "font:SetFont('Fonts\\\\FRIZQT__.TTF', 10, '')",
      "font:SetTextColor(1, 0.5, 0)",
      "font:SetJustifyH('LEFT')",
      "font:SetSpacing(2)",
      "local fs = UIParent:CreateFontString()",
      "print(pcall(fs.SetText, fs, 'abcd'))",
      "fs:SetFontObject(font)",
      "fs:SetText('abcd')",
      "print(fs:GetFontObject() == font, fs:GetFont())",
      "print(fs:GetTextColor())",
      "print(fs:GetJustifyH(), fs:GetSpacing(), fs:GetStringWidth(), fs:GetStringHeight())",
      "font:SetFont('Fonts\\\\FRIZQT__.TTF', 20, '')",
      "font:SetTextColor(0, 0, 1)",
      "print(fs:GetFont())",
      "print(fs:GetTextColor())",
      "print(fs:GetStringWidth(), fs:GetStringHeight())",
    );
    expect(session.printed[0]).toMatch(/^false\s.*Font not set/);
    expect(session.printed.slice(1)).toEqual([
      "true Fonts\\FRIZQT__.TTF 10 ",
      "1 0.5 0 1",
      "LEFT 2 20 10",
      "Fonts\\FRIZQT__.TTF 20 ",
      "0 0 1 1",
      "40 20",
    ]);
  });

  it("lets values set on the string win over its font object's", async () => {
    const session = await run(
      "local font = CreateFont('MyFont')",
      "font:SetFont('Fonts\\\\FRIZQT__.TTF', 10, '')",
      "font:SetTextColor(1, 0, 0)",
      "local fs = UIParent:CreateFontString()",
      "fs:SetFontObject('MyFont')",
      "fs:SetTextColor(0, 1, 0)",
      "fs:SetFont('Fonts\\\\ARIALN.TTF', 8, 'OUTLINE')",
      "fs:SetShadowOffset(1, -1)",
      "font:SetTextColor(0, 0, 1)",
      "print(fs:GetTextColor())",
      "print(fs:GetFont())",
      "print(fs:GetShadowOffset())",
      "print(fs:GetShadowColor())",
      "fs:SetFontObject(nil)",
      "print(fs:GetFontObject())",
    );
    expect(session.printed).toEqual(["0 1 0 1", "Fonts\\ARIALN.TTF 8 OUTLINE", "1 -1", "0 0 0 0", "nil"]);
  });

  it("rejects a font object that does not exist", async () => {
    const session = await run("local fs = UIParent:CreateFontString()", "print(pcall(fs.SetFontObject, fs, 'NoSuchFont'))", "print(pcall(fs.SetFontObject, fs, {}))");
    expect(session.printed[0]).toMatch(/^false\s.*SetFontObject/);
    expect(session.printed[1]).toMatch(/^false\s.*SetFontObject/);
  });

  it("shows its font object's font in the snapshot", async () => {
    const session = await run(
      "local font = CreateFont('MyFont')",
      "font:SetFont('Fonts\\\\ARIALN.TTF', 16, 'OUTLINE')",
      "font:SetTextColor(1, 0, 0)",
      "local fs = UIParent:CreateFontString('Label')",
      "fs:SetFontObject(font)",
      "fs:SetText('hi')",
    );
    const label = session.result().snapshot.nodes.find((node) => node.name === "Label");
    expect(label).toMatchObject({ font: "Fonts\\ARIALN.TTF", fontHeight: 16, fontFlags: "OUTLINE", textColor: { r: 1, g: 0, b: 0, a: 1 }, stringWidth: 16 });
  });
});

describe("CreateFontString templates", () => {
  it("gives the font string the font object its template names", async () => {
    const session = await run(
      "local first, second = CreateFont('First'), CreateFont('Second')",
      "first:SetFont('Fonts\\\\FRIZQT__.TTF', 10, '')",
      "second:SetFont('Fonts\\\\ARIALN.TTF', 20, '')",
      "local a = UIParent:CreateFontString(nil, 'ARTWORK', 'First')",
      "a:SetText('ab')",
      "print(a:GetFontObject() == first, a:GetStringWidth())",
      "local b = UIParent:CreateFontString('Named', 'OVERLAY', 'First, Second')",
      "print(b:GetFontObject() == second, b:GetFont())",
      "local c = UIParent:CreateFontString(nil, 'ARTWORK', 'NoSuchTemplate')",
      "print(c:GetFontObject(), c:GetFont())",
      "print(pcall(UIParent.CreateFontString, UIParent, nil, 'ARTWORK', 7))",
    );
    expect(session.printed.slice(0, 3)).toEqual(["true 10", "true Fonts\\ARIALN.TTF 20 ", "nil nil"]);
    expect(session.printed[3]).toMatch(/^false\s.*CreateFontString/);
  });
});

describe("EditBox font objects", () => {
  it("follows a font object for its font, colour and justification", async () => {
    const session = await run(
      "local font = CreateFont('MyFont')",
      "font:SetFont('Fonts\\\\FRIZQT__.TTF', 11, '')",
      "font:SetTextColor(0.5, 0.5, 0.5)",
      "font:SetJustifyH('RIGHT')",
      "local box = CreateFrame('EditBox', 'Box', UIParent)",
      "print(box:GetFont(), box:GetJustifyH(), box:GetFontObject())",
      "box:SetFontObject(font)",
      "print(box:GetFontObject() == font, box:GetFont())",
      "print(box:GetTextColor())",
      "print(box:GetJustifyH())",
    );
    expect(session.printed).toEqual(["nil LEFT nil", "true Fonts\\FRIZQT__.TTF 11 ", "0.5 0.5 0.5 1", "RIGHT"]);
  });
});

describe("Button font objects", () => {
  const BUTTON = [
    "local normal, highlight, disabled = CreateFont('Normal'), CreateFont('Highlight'), CreateFont('Disabled')",
    "normal:SetFont('Fonts\\\\FRIZQT__.TTF', 12, '') normal:SetTextColor(1, 1, 1)",
    "highlight:SetFont('Fonts\\\\FRIZQT__.TTF', 14, '') highlight:SetTextColor(1, 1, 0)",
    "disabled:SetFont('Fonts\\\\FRIZQT__.TTF', 10, '') disabled:SetTextColor(0.5, 0.5, 0.5)",
    "local b = CreateFrame('Button', 'B', UIParent)",
    "b:SetSize(100, 30)",
    "b:SetPoint('BOTTOMLEFT', UIParent, 'BOTTOMLEFT', 10, 10)",
    "b:SetText('Go')",
  ];

  it("uses the normal, highlight and disabled font object for the matching state", async () => {
    const session = await run(
      ...BUTTON,
      "b:SetNormalFontObject(normal)",
      "b:SetHighlightFontObject('Highlight')",
      "b:SetDisabledFontObject(disabled)",
      "print(b:GetNormalFontObject() == normal, b:GetHighlightFontObject() == highlight, b:GetDisabledFontObject() == disabled)",
      "print(b:GetFontString():GetFontObject() == normal, b:GetFontString():GetTextColor())",
      "b:LockHighlight()",
      "print(b:GetFontString():GetFontObject() == highlight, b:GetFontString():GetTextColor())",
      "b:UnlockHighlight()",
      "b:Disable()",
      "print(b:GetFontString():GetFontObject() == disabled, b:GetFontString():GetTextColor())",
      "b:Enable()",
      "print(b:GetFontString():GetFontObject() == normal)",
    );
    expect(session.printed).toEqual(["true true true", "true 1 1 1 1", "true 1 1 0 1", "true 0.5 0.5 0.5 1", "true"]);
    expect(session.result().errors).toEqual([]);
  });

  it("switches to the highlight font object while the pointer is over the button", async () => {
    const session = await run(...BUTTON, "b:SetNormalFontObject(normal)", "b:SetHighlightFontObject(highlight)");
    const font = () => lua.run("return B:GetFontString():GetFont()", "=font").values[1];
    expect(font()).toBe(12);
    session.frames.input.pointerMove(50, 20);
    expect(font()).toBe(14);
    session.frames.input.pointerMove(500, 500);
    expect(font()).toBe(12);
  });

  it("uses the normal font object for a state without its own and keeps the default font without any", async () => {
    const session = await run(
      "local b = CreateFrame('Button', 'B', UIParent)",
      "b:SetText('Go')",
      "print(b:GetFontString():GetFont())",
      "b:LockHighlight()",
      "print(b:GetFontString():GetFont())",
      ...BUTTON.slice(0, 4),
      "b:SetNormalFontObject(normal)",
      "b:LockHighlight()",
      "print(b:GetFontString():GetFontObject() == normal)",
    );
    expect(session.printed).toEqual(["Fonts\\FRIZQT__.TTF 12 ", "Fonts\\FRIZQT__.TTF 12 ", "true"]);
  });

  it("takes a font object set before the text exists", async () => {
    const session = await run(
      ...BUTTON.slice(0, 4),
      "local b = CreateFrame('Button')",
      "b:SetNormalFontObject(highlight)",
      "b:SetText('Go')",
      "print(b:GetFontString():GetFont())",
    );
    expect(session.printed).toEqual(["Fonts\\FRIZQT__.TTF 14 "]);
  });

  it("rejects a font object that does not exist", async () => {
    const session = await run("local b = CreateFrame('Button')", "print(pcall(b.SetNormalFontObject, b, 'NoSuchFont'))");
    expect(session.printed[0]).toMatch(/^false\s.*SetNormalFontObject/);
  });
});

describe("XML fonts", () => {
  const FONTS = `<Ui>
  <Font name="BaseFont" font="Fonts\\FRIZQT__.TTF" virtual="true" justifyH="LEFT">
    <FontHeight val="12"/>
    <Color r="1" g="0.5" b="0.25"/>
    <Shadow><Offset x="1" y="-1"/><Color r="0" g="0" b="0.5"/></Shadow>
  </Font>
  <Font name="BigFont" inherits="BaseFont" virtual="true"><FontHeight val="20"/></Font>
  <FontFamily name="FamilyFont" virtual="true">
    <Member alphabet="roman"><Font font="Fonts\\ARIALN.TTF" height="9" outline="NORMAL"/></Member>
    <Member alphabet="korean"><Font font="Fonts\\2002.TTF" height="11"/></Member>
  </FontFamily>
</Ui>`;

  it("creates global font objects from <Font> and <FontFamily>, with inheritance", async () => {
    const session = await runXml(
      FONTS,
      "print(BaseFont:GetObjectType(), BaseFont:GetFont())",
      "print(BaseFont:GetTextColor())",
      "print(BaseFont:GetShadowOffset())",
      "print(BaseFont:GetShadowColor())",
      "print(BaseFont:GetJustifyH())",
      "print(BigFont:GetFont())",
      "print(BigFont:GetTextColor())",
      "print(BigFont:GetJustifyH(), BigFont:GetFontObject() == BaseFont)",
      "print(FamilyFont:GetFont())",
    );
    expect(session.printed).toEqual([
      "Font Fonts\\FRIZQT__.TTF 12 ",
      "1 0.5 0.25 1",
      "1 -1",
      "0 0 0.5 1",
      "LEFT",
      "Fonts\\FRIZQT__.TTF 20 ",
      "1 0.5 0.25 1",
      "LEFT true",
      "Fonts\\ARIALN.TTF 9 OUTLINE",
    ]);
    expect(session.result().errors).toEqual([]);
  });

  it("gives a FontString inheriting a font object a live link to it", async () => {
    const session = await runXml(
      `<Ui>${FONTS.slice(4, -5)}<Frame name="Host" parent="UIParent"><Layers><Layer level="ARTWORK">
        <FontString name="Label" inherits="BaseFont" text="abcd"/>
        <FontString name="Mine" inherits="BaseFont" text="x" justifyH="RIGHT"/>
      </Layer></Layers></Frame></Ui>`,
      "print(Label:GetFontObject() == BaseFont, Label:GetFont())",
      "BaseFont:SetFont('Fonts\\\\FRIZQT__.TTF', 30, '')",
      "print(Label:GetFont())",
      "print(Label:GetJustifyH(), Mine:GetJustifyH())",
    );
    expect(session.printed).toEqual(["true Fonts\\FRIZQT__.TTF 12 ", "Fonts\\FRIZQT__.TTF 30 ", "LEFT RIGHT"]);
    expect(session.result().errors).toEqual([]);
  });

  it("takes a FontString font attribute that names a font object as that font object, and any other as a font file", async () => {
    const session = await runXml(
      `<Ui>${FONTS.slice(4, -5)}<Frame name="Host" parent="UIParent"><Layers><Layer level="ARTWORK">
        <FontString name="Named" font="BigFont" text="abcd"/>
        <FontString name="Filed" font="Fonts\\ARIALN.TTF" inherits="BaseFont" text="x"/>
      </Layer></Layers></Frame></Ui>`,
      "print(Named:GetFontObject() == BigFont, Named:GetFont())",
      "print(Filed:GetFontObject() == BaseFont, Filed:GetFont())",
    );
    expect(session.printed).toEqual(["true Fonts\\FRIZQT__.TTF 20 ", "true Fonts\\ARIALN.TTF 12 "]);
    expect(session.result().errors).toEqual([]);
  });

  it("applies Button <NormalFont style=> and reports an unknown font object once", async () => {
    const session = await runXml(
      `<Ui>${FONTS.slice(4, -5)}
        <Button name="Plain" parent="UIParent"><NormalFont style="BigFont"/></Button>
        <Button name="Broken" parent="UIParent"><NormalFont style="NoSuchFont"/></Button>
        <Button name="Broken2" parent="UIParent"><NormalFont style="NoSuchFont"/></Button>
      </Ui>`,
      "print(Plain:GetNormalFontObject() == BigFont, Broken:GetNormalFontObject())",
    );
    expect(session.printed).toEqual(["true nil"]);
    expect(session.result().errors.map((error) => error.message)).toEqual(['MyAddon/Fonts.xml:14: Font object "NoSuchFont" is not available']);
  });
});
