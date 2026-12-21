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

const BOX = (name: string, left: number, bottom: number, width = 100, height = 100, type = "Frame") => [
  `local ${name} = CreateFrame('${type}', '${name}', UIParent)`,
  `${name}:SetSize(${width}, ${height})`,
  `${name}:SetPoint('BOTTOMLEFT', UIParent, 'BOTTOMLEFT', ${left}, ${bottom})`,
];

function newLines(session: { readonly printed: readonly string[] }): () => string[] {
  let seen = 0;
  return () => {
    const lines = session.printed.slice(seen);
    seen = session.printed.length;
    return lines;
  };
}

const REPORT = (name: string, ...scripts: string[]) =>
  scripts.map((script) => `${name}:SetScript('${script}', function(self, ...) print('${name}', '${script}', ...) end)`);

describe("hit testing", () => {
  it("clicks the topmost mouse-enabled frame by strata, then level, then creation order", async () => {
    const session = await run(
      ...BOX("low", 0, 0, 100, 100, "Button"),
      ...BOX("high", 0, 0, 100, 100, "Button"),
      ...BOX("top", 0, 0, 100, 100, "Button"),
      ...REPORT("low", "OnClick"),
      ...REPORT("high", "OnClick"),
      ...REPORT("top", "OnClick"),
    );
    session.frames.input.pointerDown(50, 50);
    session.frames.input.pointerUp(50, 50);
    expect(session.printed).toEqual(["top OnClick LeftButton false"]);
  });

  it("puts a higher frame level above a lower one, and a higher strata above any level", async () => {
    const session = await run(
      ...BOX("a", 0, 0, 100, 100, "Button"),
      ...BOX("b", 0, 0, 100, 100, "Button"),
      ...REPORT("a", "OnClick"),
      ...REPORT("b", "OnClick"),
      "a:SetFrameLevel(20)",
      "b:SetFrameLevel(10)",
    );
    session.frames.input.pointerDown(50, 50);
    session.frames.input.pointerUp(50, 50);
    expect(session.printed).toEqual(["a OnClick LeftButton false"]);
    lua.run("b:SetFrameStrata('HIGH')", "=test");
    session.frames.input.pointerDown(50, 50);
    session.frames.input.pointerUp(50, 50);
    expect(session.printed.at(-1)).toBe("b OnClick LeftButton false");
  });

  it("lets a child button above its parent get the click", async () => {
    const session = await run(
      ...BOX("parent", 0, 0, 100, 100, "Button"),
      "local child = CreateFrame('Button', 'child', parent)",
      "child:SetAllPoints()",
      ...REPORT("parent", "OnClick"),
      ...REPORT("child", "OnClick"),
    );
    session.frames.input.pointerDown(50, 50);
    session.frames.input.pointerUp(50, 50);
    expect(session.printed).toEqual(["child OnClick LeftButton false"]);
  });

  it("skips hidden frames, frames under a hidden parent and frames without the mouse enabled", async () => {
    const session = await run(
      ...BOX("below", 0, 0, 100, 100, "Button"),
      ...BOX("hidden", 0, 0, 100, 100, "Button"),
      ...BOX("inert", 0, 0, 100, 100, "Button"),
      ...BOX("holder", 0, 0, 100, 100),
      "local nested = CreateFrame('Button', 'nested', holder)",
      "nested:SetAllPoints()",
      ...REPORT("below", "OnClick"),
      ...REPORT("hidden", "OnClick"),
      ...REPORT("inert", "OnClick"),
      ...REPORT("nested", "OnClick"),
      "holder:Hide()",
      "hidden:Hide()",
      "inert:EnableMouse(false)",
    );
    session.frames.input.pointerDown(50, 50);
    session.frames.input.pointerUp(50, 50);
    expect(session.printed).toEqual(["below OnClick LeftButton false"]);
  });

  it("does not hit a plain frame, whose mouse is off, but does once it is enabled", async () => {
    const session = await run(...BOX("f", 0, 0), ...REPORT("f", "OnMouseDown"));
    session.frames.input.pointerDown(50, 50);
    expect(session.printed).toEqual([]);
    expect(session.frames.input.hitTest(50, 50)).toBeNull();
    lua.run("f:EnableMouse(true)", "=test");
    expect(session.frames.input.hitTest(50, 50)).toBe(session.frames.findByName("f"));
  });

  it("honours hit rectangle insets and the frame's own rectangle", async () => {
    const session = await run(...BOX("f", 100, 100, 100, 100), "f:EnableMouse(true)", "f:SetHitRectInsets(10, 20, 30, 40)");
    const hit = (x: number, y: number) => session.frames.input.hitTest(x, y)?.GetName() ?? null;
    expect(hit(105, 150)).toBeNull();
    expect(hit(115, 150)).toBe("f");
    expect(hit(185, 150)).toBeNull();
    expect(hit(150, 175)).toBeNull();
    expect(hit(150, 145)).toBe("f");
    expect(hit(150, 135)).toBeNull();
    expect(hit(99, 99)).toBeNull();
    expect(session.printed).toEqual([]);
  });

  it("hits a button inside a clipping scroll frame only where the scroll frame is", async () => {
    const session = await run(
      ...BOX("scroll", 100, 100, 100, 100, "ScrollFrame"),
      "local content = CreateFrame('Frame', 'content', scroll)",
      "content:SetSize(400, 400)",
      "scroll:SetScrollChild(content)",
      "local wide = CreateFrame('Button', 'wide', content)",
      "wide:SetSize(400, 400)",
      "wide:SetPoint('TOPLEFT')",
    );
    const hit = (x: number, y: number) => session.frames.input.hitTest(x, y)?.GetName() ?? null;
    expect(hit(150, 150)).toBe("wide");
    expect(hit(250, 150)).toBeNull();
    expect(hit(150, 250)).toBeNull();
    expect(hit(150, 50)).toBeNull();
  });
});

describe("hover", () => {
  it("runs OnEnter and OnLeave as the pointer moves between frames", async () => {
    const session = await run(
      ...BOX("a", 0, 0, 100, 100, "Button"),
      ...BOX("b", 200, 0, 100, 100, "Button"),
      ...REPORT("a", "OnEnter", "OnLeave"),
      ...REPORT("b", "OnEnter", "OnLeave"),
    );
    session.frames.input.pointerMove(50, 50);
    session.frames.input.pointerMove(60, 60);
    session.frames.input.pointerMove(150, 50);
    session.frames.input.pointerMove(250, 50);
    session.frames.input.pointerMove(500, 500);
    expect(session.printed).toEqual(["a OnEnter true", "a OnLeave true", "b OnEnter true", "b OnLeave true"]);
  });

  it("runs OnLeave when the frame under a still pointer is hidden, on the next frame", async () => {
    const session = await run(...BOX("a", 0, 0, 100, 100, "Button"), ...REPORT("a", "OnEnter", "OnLeave"));
    session.frames.input.pointerMove(50, 50);
    lua.run("a:Hide()", "=test");
    expect(session.printed).toEqual(["a OnEnter true"]);
    session.advance(0.016);
    expect(session.printed).toEqual(["a OnEnter true", "a OnLeave false"]);
  });

  it("runs OnEnter and OnLeave on a disabled button only with motion scripts while disabled", async () => {
    const session = await run(
      ...BOX("a", 0, 0, 100, 100, "Button"),
      ...REPORT("a", "OnEnter", "OnLeave"),
      "a:Disable()",
      "print(a:GetMotionScriptsWhileDisabled())",
    );
    session.frames.input.pointerMove(50, 50);
    session.frames.input.pointerMove(500, 500);
    lua.run("a:SetMotionScriptsWhileDisabled(true) print(a:GetMotionScriptsWhileDisabled())", "=test");
    session.frames.input.pointerMove(50, 50);
    session.frames.input.pointerMove(500, 500);
    expect(session.printed).toEqual(["false", "true", "a OnEnter true", "a OnLeave true"]);
  });

  it("shows the highlight texture while the pointer is over an enabled button", async () => {
    const session = await run(
      ...BOX("a", 0, 0, 100, 100, "Button"),
      "a:SetHighlightTexture('Interface\\\\Highlight')",
      "print(a:GetHighlightTexture():IsShown())",
    );
    const highlight = () => lua.run("return a:GetHighlightTexture():IsShown()", "=test").values[0];
    expect(highlight()).toBe(false);
    session.frames.input.pointerMove(50, 50);
    expect(highlight()).toBe(true);
    lua.run("a:Disable()", "=test");
    expect(highlight()).toBe(false);
    lua.run("a:Enable()", "=test");
    expect(highlight()).toBe(true);
    session.frames.input.pointerMove(500, 500);
    expect(highlight()).toBe(false);
  });
});

describe("mouse buttons", () => {
  it("runs OnMouseDown, OnMouseUp and OnClick for a press and release on one button", async () => {
    const session = await run(...BOX("a", 0, 0, 100, 100, "Button"), ...REPORT("a", "OnMouseDown", "OnMouseUp", "OnClick"));
    session.frames.input.pointerDown(50, 50);
    session.frames.input.pointerUp(50, 50);
    expect(session.printed).toEqual(["a OnMouseDown LeftButton", "a OnMouseUp LeftButton", "a OnClick LeftButton false"]);
  });

  it("does not click when the release is over another frame or off every frame", async () => {
    const session = await run(
      ...BOX("a", 0, 0, 100, 100, "Button"),
      ...BOX("b", 200, 0, 100, 100, "Button"),
      ...REPORT("a", "OnClick"),
      ...REPORT("b", "OnClick", "OnMouseUp"),
    );
    session.frames.input.pointerDown(50, 50);
    session.frames.input.pointerUp(250, 50);
    session.frames.input.pointerDown(50, 50);
    session.frames.input.pointerUp(500, 500);
    expect(session.printed).toEqual([]);
  });

  it("clicks only the registered buttons and directions", async () => {
    const session = await run(
      ...BOX("a", 0, 0, 100, 100, "Button"),
      ...REPORT("a", "OnClick"),
      "a:RegisterForClicks('RightButtonUp')",
    );
    session.frames.input.pointerDown(50, 50, "LeftButton");
    session.frames.input.pointerUp(50, 50, "LeftButton");
    session.frames.input.pointerDown(50, 50, "RightButton");
    session.frames.input.pointerUp(50, 50, "RightButton");
    expect(session.printed).toEqual(["a OnClick RightButton false"]);
  });

  it("clicks on press for a down registration and on both for AnyUp with AnyDown", async () => {
    const session = await run(
      ...BOX("down", 0, 0, 100, 100, "Button"),
      ...BOX("both", 200, 0, 100, 100, "Button"),
      ...REPORT("down", "OnClick"),
      ...REPORT("both", "OnClick"),
      "down:RegisterForClicks('LeftButtonDown')",
      "both:RegisterForClicks('AnyUp', 'AnyDown')",
    );
    session.frames.input.pointerDown(50, 50);
    expect(session.printed).toEqual(["down OnClick LeftButton true"]);
    session.frames.input.pointerUp(50, 50);
    expect(session.printed).toHaveLength(1);
    session.frames.input.pointerDown(250, 50, "MiddleButton");
    session.frames.input.pointerUp(250, 50, "MiddleButton");
    expect(session.printed.slice(1)).toEqual(["both OnClick MiddleButton true", "both OnClick MiddleButton false"]);
  });

  it("does not click a disabled button but still runs its mouse scripts", async () => {
    const session = await run(...BOX("a", 0, 0, 100, 100, "Button"), ...REPORT("a", "OnMouseDown", "OnClick"), "a:Disable()");
    session.frames.input.pointerDown(50, 50);
    session.frames.input.pointerUp(50, 50);
    expect(session.printed).toEqual(["a OnMouseDown LeftButton"]);
  });

  it("pushes the button while the mouse is held and releases it afterwards", async () => {
    const session = await run(...BOX("a", 0, 0, 100, 100, "Button"));
    const state = () => lua.run("return a:GetButtonState()", "=test").values[0];
    session.frames.input.pointerDown(50, 50);
    expect(state()).toBe("PUSHED");
    session.frames.input.pointerUp(50, 50);
    expect(state()).toBe("NORMAL");
  });

  it("toggles a check button on click", async () => {
    const session = await run(...BOX("c", 0, 0, 100, 100, "CheckButton"), ...REPORT("c", "OnClick"));
    session.frames.input.pointerDown(50, 50);
    session.frames.input.pointerUp(50, 50);
    expect(lua.run("return c:GetChecked()", "=test").values[0]).toBe(true);
    session.frames.input.pointerDown(50, 50);
    session.frames.input.pointerUp(50, 50);
    expect(lua.run("return c:GetChecked()", "=test").values[0]).toBe(false);
  });

  it("sends the release to the frame that got the press", async () => {
    const session = await run(
      ...BOX("a", 0, 0, 100, 100, "Button"),
      ...BOX("b", 200, 0, 100, 100, "Button"),
      ...REPORT("a", "OnMouseUp"),
      ...REPORT("b", "OnMouseUp"),
    );
    session.frames.input.pointerDown(50, 50);
    session.frames.input.pointerUp(250, 50);
    expect(session.printed).toEqual(["a OnMouseUp LeftButton"]);
  });

  it("ignores a release with no press", async () => {
    const session = await run(...BOX("a", 0, 0, 100, 100, "Button"), ...REPORT("a", "OnMouseUp", "OnClick"));
    session.frames.input.pointerUp(50, 50);
    expect(session.printed).toEqual([]);
  });

  it("does not click a frame behind a mouse-enabled frame, which takes the press", async () => {
    const session = await run(
      ...BOX("back", 0, 0, 100, 100, "Button"),
      ...BOX("front", 0, 0, 100, 100),
      "front:EnableMouse(true)",
      ...REPORT("back", "OnClick"),
      ...REPORT("front", "OnMouseDown"),
    );
    session.frames.input.pointerDown(50, 50);
    session.frames.input.pointerUp(50, 50);
    expect(session.printed).toEqual(["front OnMouseDown LeftButton"]);
  });
});

describe("mouse wheel", () => {
  it("runs OnMouseWheel on the topmost wheel-enabled frame under the pointer", async () => {
    const session = await run(
      ...BOX("back", 0, 0, 100, 100),
      ...BOX("front", 0, 0, 100, 100),
      ...BOX("plain", 0, 0, 100, 100, "Button"),
      ...REPORT("back", "OnMouseWheel"),
      ...REPORT("front", "OnMouseWheel"),
      "back:EnableMouseWheel(true)",
      "front:EnableMouseWheel(true)",
      "print(back:IsMouseWheelEnabled(), plain:IsMouseWheelEnabled())",
    );
    session.frames.input.wheel(50, 50, -1);
    session.frames.input.wheel(500, 500, 1);
    expect(session.printed).toEqual(["true false", "front OnMouseWheel -1"]);
  });

  it("scrolls a scroll frame from an addon handler", async () => {
    const session = await run(
      ...BOX("scroll", 0, 0, 100, 100, "ScrollFrame"),
      "local child = CreateFrame('Frame', nil, scroll)",
      "child:SetSize(100, 300)",
      "scroll:SetScrollChild(child)",
      "scroll:EnableMouseWheel(true)",
      "scroll:SetScript('OnMouseWheel', function(self, delta) self:SetVerticalScroll(math.min(200, math.max(0, self:GetVerticalScroll() - delta * 30))) end)",
    );
    session.frames.input.wheel(50, 50, -1);
    session.frames.input.wheel(50, 50, -1);
    session.frames.input.wheel(50, 50, 1);
    expect(lua.run("return scroll:GetVerticalScroll()", "=test").values[0]).toBe(30);
  });
});

describe("dragging", () => {
  it("runs OnDragStart once the pointer travels with the button held, and OnDragStop on release", async () => {
    const session = await run(
      ...BOX("a", 0, 0, 100, 100, "Button"),
      ...REPORT("a", "OnDragStart", "OnDragStop", "OnMouseUp", "OnClick"),
      "a:RegisterForDrag('LeftButton')",
    );
    session.frames.input.pointerDown(50, 50);
    session.frames.input.pointerMove(51, 50);
    expect(session.printed).toEqual([]);
    session.frames.input.pointerMove(70, 50);
    session.frames.input.pointerMove(90, 50);
    session.frames.input.pointerUp(90, 50);
    expect(session.printed).toEqual(["a OnDragStart LeftButton", "a OnMouseUp LeftButton", "a OnDragStop"]);
  });

  it("does not start a drag for an unregistered button or a frame not registered", async () => {
    const session = await run(
      ...BOX("a", 0, 0, 100, 100, "Button"),
      ...BOX("b", 200, 0, 100, 100, "Button"),
      ...REPORT("a", "OnDragStart"),
      ...REPORT("b", "OnDragStart"),
      "a:RegisterForDrag('RightButton')",
    );
    session.frames.input.pointerDown(50, 50);
    session.frames.input.pointerMove(90, 50);
    session.frames.input.pointerUp(90, 50);
    session.frames.input.pointerDown(250, 50);
    session.frames.input.pointerMove(290, 50);
    session.frames.input.pointerUp(290, 50);
    expect(session.printed).toEqual([]);
  });

  it("moves a movable frame with the pointer between StartMoving and StopMovingOrSizing", async () => {
    const session = await run(
      ...BOX("window", 100, 100, 200, 100),
      "window:SetMovable(true)",
      "window:EnableMouse(true)",
      "window:RegisterForDrag('LeftButton')",
      "window:SetScript('OnDragStart', function(self) self:StartMoving() end)",
      "window:SetScript('OnDragStop', function(self) self:StopMovingOrSizing() end)",
    );
    const left = () => lua.run("return window:GetLeft(), window:GetBottom()", "=test").values;
    session.frames.input.pointerDown(150, 150);
    session.frames.input.pointerMove(250, 190);
    expect(left()).toEqual([100, 100]);
    session.frames.input.pointerMove(400, 300);
    expect(left()).toEqual([250, 210]);
    session.frames.input.pointerUp(400, 300);
    session.frames.input.pointerMove(600, 600);
    expect(left()).toEqual([250, 210]);
    expect(session.result().errors).toEqual([]);
  });

  it("moves from OnMouseDown and OnMouseUp handlers too, keeping the anchor in screen terms", async () => {
    const session = await run(
      ...BOX("window", 100, 100, 200, 100),
      "window:SetMovable(true)",
      "window:EnableMouse(true)",
      "window:SetScript('OnMouseDown', function(self) self:StartMoving() end)",
      "window:SetScript('OnMouseUp', function(self) self:StopMovingOrSizing() end)",
    );
    session.frames.input.pointerDown(110, 110);
    session.frames.input.pointerMove(130, 120);
    session.frames.input.pointerUp(130, 120);
    expect(lua.run("return window:GetPoint(1)", "=test").values).toEqual(["BOTTOMLEFT", expect.anything(), "BOTTOMLEFT", 120, 110]);
    expect(lua.run("return window:GetNumPoints()", "=test").values).toEqual([1]);
  });

  it("does not move a frame that is not movable", async () => {
    const session = await run(
      ...BOX("window", 100, 100, 200, 100),
      "window:EnableMouse(true)",
      "window:SetScript('OnMouseDown', function(self) self:StartMoving() end)",
    );
    session.frames.input.pointerDown(110, 110);
    session.frames.input.pointerMove(300, 300);
    expect(lua.run("return window:GetLeft(), window:GetBottom()", "=test").values).toEqual([100, 100]);
  });

  it("keeps a clamped frame on the screen", async () => {
    const session = await run(
      ...BOX("window", 100, 100, 200, 100),
      "window:SetMovable(true)",
      "window:SetClampedToScreen(true)",
      "print(window:IsClampedToScreen(), window:IsMovable())",
      "window:EnableMouse(true)",
      "window:SetScript('OnMouseDown', function(self) self:StartMoving() end)",
    );
    session.frames.input.pointerDown(110, 110);
    session.frames.input.pointerMove(-500, 5000);
    expect(lua.run("return window:GetLeft(), window:GetTop()", "=test").values).toEqual([0, 768]);
    expect(session.printed).toEqual(["true true"]);
  });
});

describe("sliders", () => {
  const SLIDER = [
    ...BOX("s", 100, 100, 100, 20, "Slider"),
    "s:SetOrientation('HORIZONTAL')",
    "s:SetThumbTexture('Interface\\\\Thumb')",
    "s:GetThumbTexture():SetSize(20, 20)",
    "s:SetMinMaxValues(0, 100)",
    "s:SetScript('OnValueChanged', function(self, value) print('value', value) end)",
  ];

  it("moves the value with the pointer while the thumb is dragged", async () => {
    const session = await run(...SLIDER);
    session.frames.input.pointerDown(110, 110);
    expect(session.printed).toEqual([]);
    session.frames.input.pointerMove(110, 110);
    session.frames.input.pointerDown(150, 110);
    session.frames.input.pointerMove(190, 110);
    session.frames.input.pointerMove(300, 110);
    session.frames.input.pointerUp(300, 110);
    session.frames.input.pointerMove(120, 110);
    expect(session.printed).toEqual(["value 50", "value 100"]);
  });

  it("snaps dragged values to the step only when asked to obey it", async () => {
    const session = await run(...SLIDER, "s:SetValueStep(10)");
    session.frames.input.pointerDown(160, 110);
    session.frames.input.pointerUp(160, 110);
    expect(session.printed).toEqual(["value 62.5"]);
    lua.run("s:SetObeyStepOnDrag(true)", "=test");
    session.frames.input.pointerDown(170, 110);
    session.frames.input.pointerUp(170, 110);
    expect(session.printed).toEqual(["value 62.5", "value 80"]);
  });
});

describe("keyboard", () => {
  const EDIT = [
    ...BOX("e", 0, 0, 200, 20, "EditBox"),
    "e:SetAutoFocus(false)",
    "e:SetFont('Fonts\\\\FRIZQT__.TTF', 12)",
    ...REPORT("e", "OnTextChanged", "OnEnterPressed", "OnEscapePressed", "OnTabPressed", "OnArrowPressed", "OnEditFocusGained", "OnEditFocusLost"),
  ];

  it("focuses an edit box when it is pressed and types into it with OnTextChanged(self, true)", async () => {
    const session = await run(...EDIT);
    session.frames.input.typeText("ignored");
    session.frames.input.pointerDown(50, 10);
    session.frames.input.pointerUp(50, 10);
    session.frames.input.typeText("hi!");
    expect(session.printed).toEqual([
      "e OnEditFocusGained",
      "e OnTextChanged true",
      "e OnTextChanged true",
      "e OnTextChanged true",
    ]);
    expect(lua.run("return e:GetText(), e:GetCursorPosition(), e:HasFocus()", "=test").values).toEqual(["hi!", 3, true]);
  });

  it("types at the cursor and over a highlighted range", async () => {
    const session = await run(...EDIT, "e:SetText('hello')", "e:SetFocus()", "e:SetCursorPosition(2)");
    session.frames.input.typeText("XY");
    expect(lua.run("return e:GetText()", "=test").values).toEqual(["heXYllo"]);
    lua.run("e:HighlightText(0, 7)", "=test");
    session.frames.input.typeText("z");
    expect(lua.run("return e:GetText(), e:GetCursorPosition()", "=test").values).toEqual(["z", 1]);
  });

  it("applies the maximum length, the numeric filter and the single-line rule to typing", async () => {
    const session = await run(...EDIT, "e:SetFocus()", "e:SetMaxLetters(3)");
    session.frames.input.typeText("abcdef");
    expect(lua.run("return e:GetText()", "=test").values).toEqual(["abc"]);
    lua.run("e:SetText('') e:SetMaxLetters(0) e:SetNumeric(true)", "=test");
    session.frames.input.typeText("a1b2.3");
    expect(lua.run("return e:GetText(), e:GetNumber()", "=test").values).toEqual(["123", 123]);
    lua.run("e:SetNumeric(false) e:SetText('')", "=test");
    session.frames.input.typeText("a\nb");
    expect(lua.run("return e:GetText()", "=test").values).toEqual(["ab"]);
    lua.run("e:SetMultiLine(true) e:SetText('')", "=test");
    session.frames.input.typeText("a\nb");
    expect(lua.run("return e:GetText()", "=test").values).toEqual(["a\nb"]);
  });

  it("does not run OnTextChanged for a character that changes nothing", async () => {
    const session = await run(...EDIT, "e:SetFocus()", "e:SetMaxLetters(1)", "e:SetText('a')");
    const since = newLines(session);
    since();
    session.frames.input.typeText("b");
    expect(since()).toEqual([]);
  });

  it("edits with the keys and runs the key scripts", async () => {
    const session = await run(...EDIT, "e:SetText('abcd')", "e:SetFocus()");
    const since = newLines(session);
    since();
    session.frames.input.keyDown("BACKSPACE");
    session.frames.input.keyDown("LEFT");
    session.frames.input.keyDown("DELETE");
    expect(lua.run("return e:GetText(), e:GetCursorPosition()", "=test").values).toEqual(["ab", 2]);
    session.frames.input.keyDown("HOME");
    session.frames.input.keyDown("RIGHT");
    session.frames.input.keyDown("DELETE");
    session.frames.input.keyDown("END");
    expect(lua.run("return e:GetText(), e:GetCursorPosition()", "=test").values).toEqual(["a", 1]);
    since();
    session.frames.input.keyDown("ENTER");
    session.frames.input.keyDown("TAB");
    session.frames.input.keyDown("ESCAPE");
    session.frames.input.keyDown("UP");
    expect(since()).toEqual(["e OnEnterPressed", "e OnTabPressed", "e OnEscapePressed", "e OnArrowPressed UP"]);
  });

  it("deletes the highlighted range with BACKSPACE and inserts a newline for ENTER in a multi-line box", async () => {
    const session = await run(...EDIT, "e:SetMultiLine(true)", "e:SetText('hello')", "e:SetFocus()", "e:HighlightText(1, 3)");
    session.frames.input.keyDown("BACKSPACE");
    expect(lua.run("return e:GetText()", "=test").values).toEqual(["hlo"]);
    session.frames.input.keyDown("ENTER");
    expect(lua.run("return e:GetText()", "=test").values).toEqual(["h\nlo"]);
    expect(session.printed.filter((line) => line.includes("OnEnterPressed"))).toEqual([]);
  });

  it("sends key events to the focused edit box, else to the topmost keyboard-enabled frame", async () => {
    const session = await run(
      ...EDIT,
      ...BOX("low", 300, 0),
      ...BOX("high", 300, 0),
      "low:EnableKeyboard(true)",
      "high:EnableKeyboard(true)",
      ...REPORT("low", "OnKeyDown", "OnKeyUp"),
      ...REPORT("high", "OnKeyDown", "OnKeyUp"),
      ...REPORT("e", "OnKeyDown", "OnKeyUp"),
      "print(high:IsKeyboardEnabled(), e:IsKeyboardEnabled())",
    );
    const since = newLines(session);
    since();
    session.frames.input.keyDown("A");
    session.frames.input.keyUp("A");
    expect(since()).toEqual(["high OnKeyDown A", "high OnKeyUp A"]);
    lua.run("e:SetFocus()", "=test");
    since();
    session.frames.input.keyDown("A");
    session.frames.input.keyUp("A");
    expect(since()).toEqual(["e OnKeyDown A", "e OnKeyUp A"]);
    lua.run("e:ClearFocus()", "=test");
    since();
    session.frames.input.keyDown("B");
    expect(since()).toEqual(["high OnKeyDown B"]);
  });

  it("runs OnSpacePressed, OnCursorChanged and OnChar while typing, OnChar only for an accepted character", async () => {
    const session = await run(...EDIT, "e:SetMaxLetters(3)", "e:SetFocus()", ...REPORT("e", "OnChar", "OnSpacePressed", "OnCursorChanged"));
    const since = newLines(session);
    since();
    session.frames.input.typeText("a bc");
    expect(since()).toEqual([
      "e OnCursorChanged 6 0 0 12",
      "e OnTextChanged true",
      "e OnChar a",
      "e OnSpacePressed",
      "e OnCursorChanged 12 0 0 12",
      "e OnTextChanged true",
      "e OnChar  ",
      "e OnCursorChanged 18 0 0 12",
      "e OnTextChanged true",
      "e OnChar b",
    ]);
    session.frames.input.keyDown("LEFT");
    session.frames.input.keyDown("LEFT");
    lua.run("e:SetCursorPosition(1)", "=test");
    expect(since()).toEqual(["e OnCursorChanged 12 0 0 12", "e OnArrowPressed LEFT", "e OnCursorChanged 6 0 0 12", "e OnArrowPressed LEFT"]);
    lua.run("e:SetMultiLine(true) e:SetMaxLetters(0) e:SetText('ab\\ncd')", "=test");
    expect(since()).toEqual(["e OnCursorChanged 12 -12 0 12", "e OnTextChanged false"]);
  });

  it("moves focus between edit boxes when each is pressed", async () => {
    const session = await run(
      ...BOX("a", 0, 0, 100, 20, "EditBox"),
      ...BOX("b", 200, 0, 100, 20, "EditBox"),
      "a:SetAutoFocus(false) b:SetAutoFocus(false)",
    );
    session.frames.input.pointerDown(50, 10);
    session.frames.input.pointerUp(50, 10);
    session.frames.input.pointerDown(250, 10);
    session.frames.input.pointerUp(250, 10);
    expect(lua.run("return a:HasFocus(), b:HasFocus()", "=test").values).toEqual([false, true]);
  });
});

describe("script errors", () => {
  it("records an error raised by an input handler and keeps going", async () => {
    const session = await run(
      ...BOX("a", 0, 0, 100, 100, "Button"),
      "a:SetScript('OnClick', function() error('boom') end)",
      ...REPORT("a", "OnMouseUp"),
    );
    session.frames.input.pointerDown(50, 50);
    session.frames.input.pointerUp(50, 50);
    const { errors } = session.result();
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ phase: "script" });
    expect(errors[0]?.message).toContain("boom");
    expect(session.printed).toEqual(["a OnMouseUp LeftButton"]);
  });
});
