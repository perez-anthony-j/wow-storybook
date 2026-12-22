import type { FrameNode } from "@wow-storybook/contracts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createLuaRuntime, fakeTextMeasurer, startPreview, type PreviewSession, type WowLuaRuntime } from "../src/index.ts";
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

function nodes(session: PreviewSession, objectType: string, parentName: string): FrameNode[] {
  const { nodes: all } = session.result().snapshot;
  const parent = all.find((node) => node.name === parentName);
  return all.filter((node) => node.objectType === objectType && node.parentId === parent?.id);
}

describe("Button", () => {
  it("has no text region until the text is set, then centres one on an unsized button", async () => {
    const session = await run(
      "local b = CreateFrame('Button', 'B', UIParent)",
      "b:SetPoint('BOTTOMLEFT', UIParent, 'BOTTOMLEFT', 100, 100)",
      "print(b:GetFontString(), b:GetText())",
      "b:SetText('Hi')",
      "print(b:GetText(), b:GetFontString():GetText(), b:GetFontString():GetParent() == b)",
    );
    expect(session.printed).toEqual(["nil ", "Hi Hi true"]);
    const [label] = nodes(session, "FontString", "B");
    expect(label?.rect).toEqual({ left: 94, bottom: 94, width: 12, height: 12 });
    expect(label?.text).toBe("Hi");
    expect(session.result().errors).toEqual([]);
  });

  it("keeps a font string supplied with SetFontString and centres it when it has no points", async () => {
    const session = await run(
      "local b = CreateFrame('Button', 'B', UIParent)",
      "b:SetSize(100, 40)",
      "b:SetPoint('BOTTOMLEFT', UIParent, 'BOTTOMLEFT', 0, 0)",
      "local fs = b:CreateFontString()",
      "fs:SetFont('Fonts\\\\ARIALN.TTF', 10)",
      "b:SetFontString(fs)",
      "b:SetText('abcd')",
      "print(b:GetFontString() == fs, fs:GetNumPoints(), fs:GetText())",
    );
    expect(session.printed).toEqual(["true 1 abcd"]);
    const [label] = nodes(session, "FontString", "B");
    expect(label?.rect).toEqual({ left: 40, bottom: 15, width: 20, height: 10 });
  });

  it("shows one of the normal, pushed and disabled textures for the state and the highlight on hover or lock", async () => {
    const session = await run(
      "local b = CreateFrame('Button', 'B', UIParent)",
      "b:SetSize(40, 40)",
      "b:SetPoint('CENTER')",
      "b:SetNormalTexture('Interface\\\\Normal')",
      "b:SetPushedTexture(132000)",
      "local disabled = b:CreateTexture()",
      "disabled:SetTexture('Interface\\\\Disabled')",
      "b:SetDisabledTexture(disabled)",
      "b:SetHighlightTexture('Interface\\\\Highlight', 'ADD')",
      "local function shown() return table.concat({tostring(b:GetNormalTexture():IsShown()), tostring(b:GetPushedTexture():IsShown()), tostring(b:GetDisabledTexture():IsShown()), tostring(b:GetHighlightTexture():IsShown())}, ' ') end",
      "print(shown())",
      "b:SetButtonState('PUSHED')",
      "print(b:GetButtonState(), shown())",
      "b:SetButtonState('NORMAL')",
      "b:Disable()",
      "print(shown())",
      "b:Enable()",
      "b:LockHighlight()",
      "print(shown())",
      "b:UnlockHighlight()",
      "print(b:GetNormalTexture():GetTexture(), b:GetPushedTexture():GetTexture(), b:GetDisabledTexture() == disabled, b:GetHighlightTexture():GetTexture())",
    );
    expect(session.printed).toEqual([
      "true false false false",
      "PUSHED false true false false",
      "false false true false",
      "true false false true",
      "Interface\\Normal 132000 true Interface\\Highlight",
    ]);
    const regions = nodes(session, "Texture", "B");
    expect(regions.map((node) => node.drawLayer)).toEqual(["ARTWORK", "ARTWORK", "ARTWORK", "HIGHLIGHT"]);
    expect(regions.every((node) => node.rect?.width === 40 && node.rect.height === 40)).toBe(true);
    expect(session.result().errors).toEqual([]);
  });

  it("falls back to the normal texture when the state has none", async () => {
    const session = await run(
      "local b = CreateFrame('Button')",
      "b:SetNormalTexture('Interface\\\\Normal')",
      "b:SetButtonState('PUSHED')",
      "print(b:GetNormalTexture():IsShown())",
      "b:Disable()",
      "print(b:GetNormalTexture():IsShown())",
    );
    expect(session.printed).toEqual(["true", "true"]);
  });

  it("enables and disables, running OnEnable and OnDisable on change only", async () => {
    const session = await run(
      "local b = CreateFrame('Button')",
      "b:SetScript('OnEnable', function() print('enable') end)",
      "b:SetScript('OnDisable', function() print('disable') end)",
      "b:Enable()",
      "b:Disable()",
      "b:Disable()",
      "print(b:IsEnabled())",
      "b:SetEnabled(true)",
      "print(b:IsEnabled())",
    );
    expect(session.printed).toEqual(["disable", "false", "enable", "true"]);
  });

  it("clicks with PreClick, OnClick and PostClick, passing the button and the down flag", async () => {
    const session = await run(
      "local b = CreateFrame('Button')",
      "for _, script in ipairs({'PreClick', 'OnClick', 'PostClick'}) do",
      "  b:SetScript(script, function(self, button, down) print(script, self == b, button, down) end)",
      "end",
      "b:Click()",
      "b:Click('RightButton', true)",
    );
    expect(session.printed).toEqual([
      "PreClick true LeftButton false",
      "OnClick true LeftButton false",
      "PostClick true LeftButton false",
      "PreClick true RightButton true",
      "OnClick true RightButton true",
      "PostClick true RightButton true",
    ]);
  });

  it("ignores Click while disabled", async () => {
    const session = await run(
      "local b = CreateFrame('Button')",
      "b:SetScript('OnClick', function() print('clicked') end)",
      "b:Disable()",
      "b:Click()",
      "b:Enable()",
      "b:Click()",
    );
    expect(session.printed).toEqual(["clicked"]);
  });

  it("rejects click registrations the client does not know", async () => {
    const session = await run(
      "local b = CreateFrame('Button')",
      "b:RegisterForClicks('LeftButtonUp', 'AnyDown')",
      "local ok, message = pcall(b.RegisterForClicks, b, 'SideButtonUp')",
      "print(ok, (string.find(message, 'RegisterForClicks', 1, true)) ~= nil)",
    );
    expect(session.printed).toEqual(["false true"]);
  });

  it("stores font objects and text per state", async () => {
    const session = await run(
      "local b = CreateFrame('Button')",
      "local font = CreateFont('ButtonFont')",
      "print(b:GetNormalFontObject(), b:GetHighlightFontObject(), b:GetDisabledFontObject())",
      "b:SetNormalFontObject(font)",
      "b:SetHighlightFontObject(font)",
      "b:SetDisabledFontObject(font)",
      "print(b:GetNormalFontObject() == font, b:GetHighlightFontObject() == font, b:GetDisabledFontObject() == font)",
    );
    expect(session.printed).toEqual(["nil nil nil", "true true true"]);
    expect(session.result().errors).toEqual([]);
  });

  it("is a Button but not a CheckButton, and rejects a non-fontstring for SetFontString", async () => {
    const session = await run(
      "local b = CreateFrame('Button')",
      "print(b:IsObjectType('Button'), b:IsObjectType('CheckButton'), b.SetChecked)",
      "print(pcall(b.SetFontString, b, CreateFrame('Frame')) )",
    );
    expect(session.printed[0]).toBe("true false nil");
    expect(session.printed[1]).toMatch(/^false\s.*SetFontString/);
  });
});

describe("CheckButton", () => {
  it("toggles on each click before OnClick runs and not on SetChecked", async () => {
    const session = await run(
      "local c = CreateFrame('CheckButton')",
      "c:SetScript('PreClick', function(self) print('pre', self:GetChecked()) end)",
      "c:SetScript('OnClick', function(self) print('click', self:GetChecked()) end)",
      "print(c:GetChecked(), c:IsObjectType('Button'))",
      "c:Click()",
      "c:Click()",
      "c:SetChecked(true)",
      "print(c:GetChecked())",
    );
    expect(session.printed).toEqual(["false true", "pre false", "click true", "pre true", "click false", "true"]);
  });

  it("shows the checked texture only while checked, and the disabled checked one while disabled", async () => {
    const session = await run(
      "local c = CreateFrame('CheckButton')",
      "c:SetCheckedTexture('Interface\\\\Checked')",
      "c:SetDisabledCheckedTexture('Interface\\\\DisabledChecked')",
      "local function shown() return tostring(c:GetCheckedTexture():IsShown()) .. ' ' .. tostring(c:GetDisabledCheckedTexture():IsShown()) end",
      "print(shown())",
      "c:SetChecked(true)",
      "print(shown())",
      "c:Disable()",
      "print(shown())",
      "c:Enable()",
      "c:SetChecked(false)",
      "print(shown(), c:GetCheckedTexture():GetTexture())",
    );
    expect(session.printed).toEqual(["false false", "true false", "false true", "false false Interface\\Checked"]);
  });

  it("shows the checked texture while disabled when there is no disabled checked texture", async () => {
    const session = await run(
      "local c = CreateFrame('CheckButton')",
      "c:SetCheckedTexture('Interface\\\\Checked')",
      "c:SetChecked(true)",
      "c:Disable()",
      "print(c:GetCheckedTexture():IsShown(), c:GetDisabledCheckedTexture())",
    );
    expect(session.printed).toEqual(["true nil"]);
  });
});

describe("EditBox", () => {
  it("has its text region and a hidden cursor texture as its first regions, the text inset by the text insets", async () => {
    const session = await run(
      "local e = CreateFrame('EditBox', 'E', UIParent)",
      "e:SetSize(180, 22)",
      "e:SetPoint('BOTTOMLEFT', UIParent, 'BOTTOMLEFT', 14, 361)",
      "e:SetFont('Fonts\\\\FRIZQT__.TTF', 10, '')",
      "e:SetTextInsets(8, 20, 2, 2)",
      "local fill = e:CreateTexture(nil, 'BACKGROUND')",
      "local text, cursor, third = e:GetRegions()",
      "print(e:GetNumRegions(), text:GetObjectType(), cursor:GetObjectType(), third == fill, cursor:IsShown())",
      "print(text:GetRect())",
      "print(cursor:GetRect())",
      "e:SetText('abc')",
      "print(text:GetText(), text:GetFont())",
    );
    expect(session.printed).toEqual(["3 FontString Texture true false", "22 363 152 18", "22 367 2 10", "abc Fonts\\FRIZQT__.TTF 10 "]);
    expect(session.result().snapshot.nodes.find((node) => node.name === "E")?.text).toBeNull();
  });

  it("gives the cursor no rectangle while the box is not visible", async () => {
    const session = await run(
      "local e = CreateFrame('EditBox', 'E', UIParent)",
      "e:SetSize(180, 22)",
      "e:SetPoint('BOTTOMLEFT', UIParent, 'BOTTOMLEFT', 14, 361)",
      "e:SetFont('Fonts\\\\FRIZQT__.TTF', 10, '')",
      "e:Hide()",
      "local text, cursor = e:GetRegions()",
      "print(cursor:GetRect())",
      "print(text:GetRect())",
    );
    expect(session.printed).toEqual(["nil", "14 361 180 22"]);
  });

  it("sets and gets text, running OnTextChanged with userInput false and OnTextSet", async () => {
    const session = await run(
      "local e = CreateFrame('EditBox')",
      "e:SetScript('OnTextChanged', function(self, userInput) print('changed', self:GetText(), userInput) end)",
      "e:SetScript('OnTextSet', function(self) print('set', self:GetText()) end)",
      "e:SetText('hello')",
      "print(e:GetText(), e:GetNumLetters(), e:GetCursorPosition())",
      "e:SetText(42)",
      "print(e:GetText())",
    );
    expect(session.printed).toEqual(["changed hello false", "set hello", "hello 5 5", "changed 42 false", "set 42", "42"]);
  });

  it("inserts at the cursor and moves the cursor", async () => {
    const session = await run(
      "local e = CreateFrame('EditBox')",
      "e:SetText('helo')",
      "e:SetCursorPosition(3)",
      "e:Insert('l')",
      "print(e:GetText(), e:GetCursorPosition())",
      "e:SetCursorPosition(99)",
      "print(e:GetCursorPosition())",
      "e:SetCursorPosition(-4)",
      "print(e:GetCursorPosition())",
    );
    expect(session.printed).toEqual(["hello 4", "5", "0"]);
  });

  it("replaces highlighted text on Insert", async () => {
    const session = await run(
      "local e = CreateFrame('EditBox')",
      "e:SetText('hello world')",
      "e:HighlightText(0, 5)",
      "e:Insert('howdy')",
      "print(e:GetText())",
      "e:HighlightText()",
      "e:Insert('x')",
      "print(e:GetText())",
    );
    expect(session.printed).toEqual(["howdy world", "x"]);
  });

  it("limits the text to SetMaxLetters, counting characters", async () => {
    const session = await run(
      "local e = CreateFrame('EditBox')",
      "e:SetMaxLetters(3)",
      "e:SetText('abcdef')",
      "print(e:GetText(), e:GetMaxLetters())",
      "e:SetMaxLetters(0)",
      "e:SetText('abcdef')",
      "e:SetMaxLetters(2)",
      "print(e:GetText())",
    );
    expect(session.printed).toEqual(["abc 3", "ab"]);
  });

  it("reads numbers with GetNumber", async () => {
    const session = await run(
      "local e = CreateFrame('EditBox')",
      "e:SetNumeric(true)",
      "print(e:IsNumeric(), e:GetNumber())",
      "e:SetText('12')",
      "print(e:GetNumber() + 1)",
      "e:SetText('1.5')",
      "print(e:GetNumber())",
      "e:SetText('abc')",
      "print(e:GetNumber())",
    );
    expect(session.printed).toEqual(["true 0", "13", "1.5", "0"]);
  });

  it("takes and gives up focus, running the focus scripts", async () => {
    const session = await run(
      "local a, b = CreateFrame('EditBox'), CreateFrame('EditBox')",
      "for name, box in pairs({a = a, b = b}) do",
      "  box:SetAutoFocus(false)",
      "  box:SetScript('OnEditFocusGained', function() print(name, 'gained') end)",
      "  box:SetScript('OnEditFocusLost', function() print(name, 'lost') end)",
      "end",
      "a:SetFocus()",
      "a:SetFocus()",
      "print(a:HasFocus(), b:HasFocus())",
      "b:SetFocus()",
      "print(a:HasFocus(), b:HasFocus())",
      "b:ClearFocus()",
      "b:ClearFocus()",
      "print(b:HasFocus())",
    );
    expect(session.printed).toEqual(["a gained", "true false", "a lost", "b gained", "false true", "b lost", "false"]);
  });

  it("takes focus when shown unless auto focus is off, and loses it when hidden", async () => {
    const session = await run(
      "local auto, manual = CreateFrame('EditBox'), CreateFrame('EditBox')",
      "print(auto:IsAutoFocus())",
      "manual:SetAutoFocus(false)",
      "auto:Hide() manual:Hide()",
      "manual:Show()",
      "print(auto:HasFocus(), manual:HasFocus())",
      "auto:Show()",
      "print(auto:HasFocus(), manual:HasFocus())",
      "auto:Hide()",
      "print(auto:HasFocus())",
    );
    expect(session.printed).toEqual(["true", "false false", "true false", "false"]);
  });

  it("ignores SetFocus while hidden", async () => {
    const session = await run("local e = CreateFrame('EditBox')", "e:SetAutoFocus(false)", "e:Hide()", "e:SetFocus()", "print(e:HasFocus())");
    expect(session.printed).toEqual(["false"]);
  });

  it("stores multi-line, insets, font and colour settings", async () => {
    const session = await run(
      "local e = CreateFrame('EditBox', 'E')",
      "e:SetSize(100, 20)",
      "e:SetPoint('BOTTOMLEFT')",
      "print(e:IsMultiLine(), e:GetFont(), e:GetJustifyH())",
      "e:SetMultiLine(true)",
      "e:SetTextInsets(1, 2, 3, 4)",
      "e:SetFont('Fonts\\\\ARIALN.TTF', 10, 'OUTLINE')",
      "e:SetTextColor(1, 0.5, 0.25)",
      "e:SetJustifyH('RIGHT')",
      "e:SetText('abcd')",
      "print(e:IsMultiLine(), e:GetTextInsets())",
      "print(e:GetFont())",
      "print(e:GetTextColor())",
    );
    expect(session.printed).toEqual(["false nil LEFT", "true 1 2 3 4", "Fonts\\ARIALN.TTF 10 OUTLINE", "1 0.5 0.25 1"]);
    const [node] = nodes(session, "FontString", "E");
    expect(node).toMatchObject({
      text: "abcd",
      font: "Fonts\\ARIALN.TTF",
      fontHeight: 10,
      fontFlags: "OUTLINE",
      textColor: { r: 1, g: 0.5, b: 0.25, a: 1 },
      justifyH: "RIGHT",
      stringWidth: 20,
      stringHeight: 10,
    });
  });
});

describe("ScrollFrame", () => {
  const SCROLL = [
    "local scroll = CreateFrame('ScrollFrame', 'Scroll', UIParent)",
    "scroll:SetSize(100, 100)",
    "scroll:SetPoint('BOTTOMLEFT', UIParent, 'BOTTOMLEFT', 50, 50)",
    "local child = CreateFrame('Frame', 'Child')",
    "child:SetSize(100, 400)",
    "scroll:SetScrollChild(child)",
  ];

  it("places the scroll child by the scroll offset and reports the range", async () => {
    const session = await run(
      ...SCROLL,
      "print(scroll:GetScrollChild() == child, child:GetParent() == scroll, scroll:GetVerticalScroll(), scroll:GetHorizontalScroll())",
      "print(scroll:GetVerticalScrollRange(), scroll:GetHorizontalScrollRange())",
      "scroll:SetVerticalScroll(40)",
      "scroll:SetHorizontalScroll(10)",
      "print(scroll:GetVerticalScroll(), scroll:GetHorizontalScroll(), child:GetLeft(), child:GetTop())",
    );
    expect(session.printed).toEqual(["true true 0 0", "300 0", "40 10 40 190"]);
    const nodesByName = new Map(session.result().snapshot.nodes.map((node) => [node.name, node]));
    expect(nodesByName.get("Scroll")).toMatchObject({ clipsChildren: true, rect: { left: 50, bottom: 50, width: 100, height: 100 } });
    expect(nodesByName.get("Child")?.rect).toEqual({ left: 40, bottom: -210, width: 100, height: 400 });
  });

  it("runs OnVerticalScroll and OnHorizontalScroll when the offset changes", async () => {
    const session = await run(
      ...SCROLL,
      "scroll:SetScript('OnVerticalScroll', function(self, offset) print('v', offset) end)",
      "scroll:SetScript('OnHorizontalScroll', function(self, offset) print('h', offset) end)",
      "scroll:SetVerticalScroll(25)",
      "scroll:SetVerticalScroll(25)",
      "scroll:SetHorizontalScroll(5)",
    );
    expect(session.printed).toEqual(["v 25", "h 5"]);
  });

  it("runs OnScrollRangeChanged from UpdateScrollChildRect when the range changed", async () => {
    const session = await run(
      ...SCROLL,
      "scroll:SetScript('OnScrollRangeChanged', function(self, x, y) print('range', x, y) end)",
      "scroll:UpdateScrollChildRect()",
      "scroll:UpdateScrollChildRect()",
      "child:SetHeight(250)",
      "scroll:UpdateScrollChildRect()",
    );
    expect(session.printed).toEqual(["range 0 300", "range 0 150"]);
  });

  it("runs OnScrollRangeChanged on the next frame when the scroll child is resized", async () => {
    const session = await run(...SCROLL, "scroll:SetScript('OnScrollRangeChanged', function(self, x, y) print('range', x, y) end)");
    expect(session.printed).toEqual(["range 0 300"]);
    lua.run("Child:SetHeight(250)", "=test");
    session.advance(0.016);
    session.advance(0.016);
    expect(session.printed).toEqual(["range 0 300", "range 0 150"]);
  });

  it("replaces the scroll child and releases the old one", async () => {
    const session = await run(
      ...SCROLL,
      "local other = CreateFrame('Frame')",
      "other:SetSize(100, 150)",
      "scroll:SetScrollChild(other)",
      "print(scroll:GetScrollChild() == other, scroll:GetVerticalScrollRange())",
    );
    expect(session.printed).toEqual(["true 50"]);
  });
});

describe("Slider", () => {
  const SLIDER = [
    "local s = CreateFrame('Slider', 'S', UIParent)",
    "s:SetSize(100, 20)",
    "s:SetPoint('BOTTOMLEFT', UIParent, 'BOTTOMLEFT', 0, 0)",
    "s:SetOrientation('HORIZONTAL')",
  ];

  it("keeps the value inside the range and runs OnValueChanged on change only", async () => {
    const session = await run(
      ...SLIDER,
      "s:SetScript('OnValueChanged', function(self, value) print('value', value) end)",
      "s:SetMinMaxValues(0, 10)",
      "print(s:GetMinMaxValues())",
      "s:SetValue(5)",
      "s:SetValue(5)",
      "s:SetValue(50)",
      "s:SetValue(-3)",
      "print(s:GetValue())",
    );
    expect(session.printed).toEqual(["0 10", "value 5", "value 10", "value 0", "0"]);
  });

  it("clamps the value when the range shrinks and runs OnMinMaxChanged", async () => {
    const session = await run(
      ...SLIDER,
      "s:SetMinMaxValues(0, 10)",
      "s:SetValue(8)",
      "s:SetScript('OnValueChanged', function(self, value) print('value', value) end)",
      "s:SetScript('OnMinMaxChanged', function(self, min, max) print('range', min, max) end)",
      "s:SetMinMaxValues(0, 5)",
      "s:SetMinMaxValues(0, 5)",
    );
    expect(session.printed).toEqual(["range 0 5", "value 5"]);
  });

  it("snaps SetValue to the step", async () => {
    const session = await run(
      ...SLIDER,
      "s:SetMinMaxValues(0, 10)",
      "print(s:GetValueStep(), s:GetObeyStepOnDrag(), s:GetStepsPerPage())",
      "s:SetValueStep(2)",
      "s:SetObeyStepOnDrag(true)",
      "s:SetStepsPerPage(3)",
      "s:SetValue(5.4)",
      "print(s:GetValue())",
      "s:SetValue(9.9)",
      "print(s:GetValue(), s:GetValueStep(), s:GetObeyStepOnDrag(), s:GetStepsPerPage())",
    );
    expect(session.printed).toEqual(["0 false 0", "6", "10 2 true 3"]);
  });

  it("moves the thumb texture along the track with the value", async () => {
    const session = await run(
      ...SLIDER,
      "print(s:GetThumbTexture())",
      "s:SetThumbTexture('Interface\\\\Thumb')",
      "local thumb = s:GetThumbTexture()",
      "thumb:SetSize(10, 20)",
      "s:SetMinMaxValues(0, 10)",
      "s:SetValue(5)",
      "print(thumb:GetObjectType(), thumb:GetTexture(), thumb:GetParent() == s, thumb:GetLeft(), thumb:GetBottom())",
      "s:SetValue(10)",
      "print(thumb:GetLeft())",
      "s:SetOrientation('VERTICAL')",
      "s:SetSize(20, 100)",
      "s:SetValue(0)",
      "print(s:GetOrientation(), thumb:GetBottom(), thumb:GetLeft())",
    );
    expect(session.printed).toEqual(["nil", "Texture Interface\\Thumb true 45 0", "90", "VERTICAL 80 5"]);
    expect(session.result().errors).toEqual([]);
  });

  it("takes a texture object as the thumb and moves it along the track", async () => {
    const session = await run(
      ...SLIDER,
      "local thumb = s:CreateTexture(nil, 'OVERLAY')",
      "thumb:SetSize(10, 20)",
      "thumb:SetColorTexture(1, 0, 0, 1)",
      "s:SetThumbTexture(thumb)",
      "s:SetMinMaxValues(0, 10)",
      "s:SetValue(5)",
      "print(s:GetThumbTexture() == thumb, thumb:GetLeft(), thumb:GetBottom())",
      "s:SetValue(10)",
      "print(thumb:GetLeft())",
    );
    expect(session.printed).toEqual(["true 45 0", "90"]);
    expect(session.result().errors).toEqual([]);
  });

  it("gives the thumb no rectangle while the slider is not visible", async () => {
    const session = await run(
      ...SLIDER,
      "s:SetThumbTexture('Interface\\\\Thumb')",
      "s:GetThumbTexture():SetSize(10, 20)",
      "s:Hide()",
      "print(s:GetThumbTexture():GetRect())",
      "s:Show()",
      "print(s:GetThumbTexture():GetLeft())",
    );
    expect(session.printed).toEqual(["nil", "0"]);
  });

  it("refuses to anchor to its own thumb", async () => {
    const session = await run(
      ...SLIDER,
      "s:SetThumbTexture('Interface\\\\Thumb')",
      "print((pcall(s.SetPoint, s, 'TOPLEFT', s:GetThumbTexture())))",
    );
    expect(session.printed).toEqual(["false"]);
  });
});

describe("StatusBar", () => {
  const BAR = [
    "local bar = CreateFrame('StatusBar', 'Bar', UIParent)",
    "bar:SetSize(200, 10)",
    "bar:SetPoint('BOTTOMLEFT', UIParent, 'BOTTOMLEFT', 20, 30)",
  ];

  it("defaults to a horizontal bar from 0 to 1 and does not take the mouse", async () => {
    const session = await run(...BAR, "print(bar:GetMinMaxValues())", "print(bar:GetValue(), bar:GetOrientation(), bar:IsMouseEnabled(), bar:GetStatusBarTexture())");
    expect(session.printed).toEqual(["0 1", "0 HORIZONTAL false nil"]);
  });

  it("sizes the bar texture to the value's share of the range", async () => {
    const session = await run(
      ...BAR,
      "bar:SetStatusBarTexture('Interface\\\\TargetingFrame\\\\UI-StatusBar')",
      "bar:SetMinMaxValues(0, 100)",
      "bar:SetValue(25)",
      "local texture = bar:GetStatusBarTexture()",
      "print(texture:GetObjectType(), texture:GetTexture(), texture:GetParent() == bar, texture:GetWidth(), texture:GetHeight(), texture:GetLeft(), texture:GetBottom())",
      "bar:SetValue(100)",
      "print(texture:GetWidth())",
      "bar:SetValue(150)",
      "print(bar:GetValue(), texture:GetWidth())",
      "bar:SetValue(-5)",
      "print(bar:GetValue(), texture:GetWidth())",
    );
    expect(session.printed).toEqual(["Texture Interface\\TargetingFrame\\UI-StatusBar true 50 10 20 30", "200", "100 200", "0 0"]);
    const [barTexture] = nodes(session, "Texture", "Bar");
    expect(barTexture?.drawLayer).toBe("BORDER");
  });

  it("fills a vertical bar from the bottom and honours the fill style", async () => {
    const session = await run(
      ...BAR,
      "bar:SetSize(10, 200)",
      "bar:SetOrientation('VERTICAL')",
      "bar:SetStatusBarTexture('Interface\\\\Bar')",
      "bar:SetMinMaxValues(0, 4)",
      "bar:SetValue(1)",
      "local t = bar:GetStatusBarTexture()",
      "print(t:GetBottom(), t:GetHeight(), t:GetWidth())",
      "bar:SetFillStyle('REVERSE')",
      "print(t:GetBottom(), t:GetHeight(), bar:GetFillStyle())",
      "bar:SetFillStyle('CENTER')",
      "print(t:GetBottom(), t:GetHeight())",
    );
    expect(session.printed).toEqual(["30 50 10", "180 50 REVERSE", "105 50"]);
  });

  it("takes a texture object as the bar and sizes it to the value", async () => {
    const session = await run(
      ...BAR,
      "bar:SetSize(200, 10)",
      "local t = bar:CreateTexture(nil, 'ARTWORK')",
      "t:SetColorTexture(0, 1, 0, 1)",
      "bar:SetStatusBarTexture(t)",
      "bar:SetMinMaxValues(0, 4)",
      "bar:SetValue(1)",
      "print(bar:GetStatusBarTexture() == t, t:GetWidth(), t:GetHeight())",
    );
    expect(session.printed).toEqual(["true 50 10"]);
    expect(session.result().errors).toEqual([]);
  });

  it("tints the bar texture with SetStatusBarColor, before or after the texture exists", async () => {
    const session = await run(
      ...BAR,
      "bar:SetStatusBarColor(1, 0, 0)",
      "print(bar:GetStatusBarColor())",
      "bar:SetStatusBarTexture('Interface\\\\Bar')",
      "print(bar:GetStatusBarTexture():GetVertexColor())",
      "bar:SetStatusBarColor(0, 1, 0, 0.5)",
      "print(bar:GetStatusBarTexture():GetVertexColor())",
    );
    expect(session.printed).toEqual(["1 0 0 1", "1 0 0 1", "0 1 0 0.5"]);
  });

  it("runs OnValueChanged on change only, with the clamped value", async () => {
    const session = await run(
      ...BAR,
      "bar:SetScript('OnValueChanged', function(self, value) print('value', value) end)",
      "bar:SetMinMaxValues(0, 10)",
      "bar:SetValue(3)",
      "bar:SetValue(3)",
      "bar:SetValue(30)",
      "bar:SetValue(10)",
    );
    expect(session.printed).toEqual(["value 3", "value 10"]);
  });

  it("rejects non-numeric values", async () => {
    const session = await run(...BAR, "print(pcall(bar.SetValue, bar, 'x'))", "print(pcall(bar.SetMinMaxValues, bar, 1))");
    expect(session.printed[0]).toMatch(/^false\s.*SetValue/);
    expect(session.printed[1]).toMatch(/^false\s.*SetMinMaxValues/);
  });
});
