import type { FrameNode } from "@wow-storybook/contracts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FIRST_FRAME_SECONDS, createLuaRuntime, fakeTextMeasurer, startPreview, type WowLuaRuntime } from "../src/index.ts";
import { START_TIME } from "../src/binding/timers.ts";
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

function named(nodes: readonly FrameNode[], name: string): FrameNode | undefined {
  return nodes.find((node) => node.name === name);
}

describe("widget objects", () => {
  it("are tables sharing one metatable per widget class, with the model's methods behind __index", async () => {
    const session = await run(
      "local a, b = CreateFrame('Frame'), CreateFrame('Frame')",
      "local button = CreateFrame('Button')",
      "local texture = a:CreateTexture()",
      "a.customField = 1",
      "print(type(a), getmetatable(a) == getmetatable(b), getmetatable(a) == getmetatable(button), a.customField, b.customField)",
      "print(a.SetPoint == getmetatable(a).__index.SetPoint, a.SetPoint == button.SetPoint, a:GetObjectType(), button:GetObjectType(), texture:GetObjectType())",
      "print(type(texture.SetTexture), type(a.SetTexture), type(texture.SetScript), type(a.SetScript), type(a.snapshotNode))",
    );
    expect(session.printed).toEqual(["table true false 1 nil", "true true Frame Button Texture", "function nil nil function nil"]);
    expect(session.result().errors).toEqual([]);
  });

  it("makes named widgets globals and provides UIParent and WorldFrame", async () => {
    const session = await run(
      "local f = CreateFrame('Frame', 'MyAddonFrame', UIParent)",
      "local t = f:CreateTexture('MyAddonTexture')",
      "print(MyAddonFrame == f, MyAddonTexture == t, f:GetParent() == UIParent, t:GetParent() == f, WorldFrame:GetParent())",
      "print(UIParent:GetName(), WorldFrame:GetName(), UIParent:GetWidth(), WorldFrame:GetHeight())",
    );
    expect(session.printed).toEqual(["true true true true nil", "UIParent WorldFrame 1365.33 768"]);
    const roots = session.result().snapshot.nodes.filter((node) => node.parentId === null);
    expect(roots.map((node) => [node.name, node.rect])).toEqual([
      ["UIParent", { left: 0, bottom: 0, width: 1365.33, height: 768 }],
      ["WorldFrame", { left: 0, bottom: 0, width: 1365.33, height: 768 }],
    ]);
  });

  it("returns multiple values, widgets and nil the way the client does", async () => {
    const session = await run(
      "local f = CreateFrame('Frame', nil, UIParent)",
      "f:SetSize(100, 50)",
      "f:SetPoint('TOPLEFT', UIParent, 'TOPLEFT', 10, -20)",
      "local point, relativeTo, relativePoint, x, y = f:GetPoint(1)",
      "print(point, relativeTo == UIParent, relativePoint, x, y, f:GetSize())",
      "print(f:GetPoint(2), select('#', UIParent:GetChildren()) >= 1, f:GetName())",
    );
    expect(session.printed).toEqual(["TOPLEFT true TOPLEFT 10 -20 100 50", "nil true nil"]);
  });

  it("lets mixin-style code copy methods off a widget metatable", async () => {
    const session = await run(
      "local source = CreateFrame('Frame')",
      "local Mixin = {}",
      "for name, method in pairs(getmetatable(source).__index) do Mixin[name] = method end",
      "local target = CreateFrame('Frame')",
      "Mixin.SetSize(target, 30, 40)",
      "print(target:GetSize())",
      "local ok, err = pcall(Mixin.SetSize, Mixin, 1, 2)",
      "print(ok, err)",
      "local texture = target:CreateTexture()",
      "print(pcall(Mixin.SetFrameLevel, texture, 1))",
    );
    expect(session.printed).toEqual([
      "30 40",
      "false Attempt to find 'this' in non-framescript object",
      "false Wrong object type for member function",
    ]);
  });

  it("raises a widget error at the calling line and stops that function", async () => {
    const session = await run("local f = CreateFrame('Frame')", "f:SetPoint('NOWHERE')", "print('unreached')");
    expect(session.printed).toEqual([]);
    expect(session.result().errors).toMatchObject([
      { message: "MyAddon/Core.lua:2: <unnamed>:SetPoint(): Invalid region point NOWHERE", file: "MyAddon/Core.lua", line: 2, call: "SetPoint", phase: "load" },
    ]);
  });

  it("reports each unknown template once, where it was requested, and creates the frame without it", async () => {
    const session = await run(
      "local a = CreateFrame('Frame', 'A', UIParent, 'BackdropTemplate')",
      "local b = CreateFrame('Button', 'B', UIParent, 'BackdropTemplate, UIPanelButtonTemplate')",
      "print(a:GetObjectType(), b:GetObjectType())",
    );
    expect(session.printed).toEqual(["Frame Button"]);
    expect(session.result().errors).toEqual([
      {
        message: 'MyAddon/Core.lua:1: CreateFrame(): template "BackdropTemplate" is not available (templates are not implemented yet)',
        file: "MyAddon/Core.lua",
        line: 1,
        call: "CreateFrame",
        stack: expect.stringMatching(/^\s*MyAddon\/Core\.lua:1: in main chunk/),
        phase: "load",
      },
      {
        message: 'MyAddon/Core.lua:2: CreateFrame(): template "UIPanelButtonTemplate" is not available (templates are not implemented yet)',
        file: "MyAddon/Core.lua",
        line: 2,
        call: "CreateFrame",
        stack: expect.stringMatching(/^\s*MyAddon\/Core\.lua:2: in main chunk/),
        phase: "load",
      },
    ]);
  });
});

describe("scripts", () => {
  it("sets, gets, hooks and checks scripts", async () => {
    const session = await run(
      "local f = CreateFrame('Frame')",
      "local function handler() end",
      "print(f:HasScript('OnShow'), f:HasScript('OnClick'), CreateFrame('Button'):HasScript('OnClick'), f:GetScript('OnShow'))",
      "f:SetScript('OnShow', handler)",
      "print(f:GetScript('OnShow') == handler)",
      "f:HookScript('OnShow', function() end)",
      "print(f:GetScript('OnShow') == handler)",
      "f:SetScript('OnShow', nil)",
      "print(f:GetScript('OnShow'))",
      "print(pcall(f.SetScript, f, 'OnClick', handler))",
    );
    expect(session.printed).toEqual(["true false true nil", "true", "true", "nil", 'false <unnamed>:SetScript(): Doesn\'t have a "OnClick" script']);
  });

  it("runs OnShow and OnHide when effective visibility changes, children included", async () => {
    const session = await run(
      "local parent = CreateFrame('Frame', 'Parent')",
      "local child = CreateFrame('Frame', 'Child', parent)",
      "local hiddenChild = CreateFrame('Frame', 'HiddenChild', parent)",
      "hiddenChild:Hide()",
      "for _, f in ipairs({ parent, child, hiddenChild }) do",
      "  f:SetScript('OnShow', function(self) print('show', self:GetName()) end)",
      "  f:SetScript('OnHide', function(self) print('hide', self:GetName()) end)",
      "end",
      "parent:HookScript('OnShow', function() print('hooked show') end)",
      "parent:Hide()",
      "parent:Hide()",
      "parent:Show()",
      "child:SetShown(false)",
      "child:SetParent(hiddenChild)",
      "child:Show()",
      "hiddenChild:Show()",
    );
    expect(session.printed).toEqual([
      "hide Parent",
      "hide Child",
      "show Parent",
      "hooked show",
      "show Child",
      "hide Child",
      "show HiddenChild",
      "show Child",
    ]);
  });

  it("runs OnUpdate on visible frames with the frame's elapsed time", async () => {
    const session = await run(
      "local shown, hidden = CreateFrame('Frame', 'Shown'), CreateFrame('Frame', 'Hidden')",
      "hidden:Hide()",
      "for _, f in ipairs({ shown, hidden }) do f:SetScript('OnUpdate', function(self, elapsed) print(self:GetName(), elapsed) end) end",
    );
    expect(session.printed).toEqual([`Shown ${FIRST_FRAME_SECONDS}`]);
    session.advance(0.5);
    expect(session.printed).toEqual([`Shown ${FIRST_FRAME_SECONDS}`, "Shown 0.5"]);
  });

  it("records a script error with phase script and carries on", async () => {
    const session = await run(
      "local f = CreateFrame('Frame')",
      "f:Hide()",
      "f:SetScript('OnShow', function() error('show failed') end)",
      "f:HookScript('OnShow', function() print('hook ran') end)",
      "f:Show()",
      "print('after show')",
    );
    expect(session.printed).toEqual(["hook ran", "after show"]);
    expect(session.result().errors).toMatchObject([{ message: "MyAddon/Core.lua:3: show failed", line: 3, phase: "script" }]);
  });
});

describe("events", () => {
  it("registers, unregisters and reports registrations", async () => {
    const session = await run(
      "local f = CreateFrame('Frame')",
      "print(f:RegisterEvent('BAG_UPDATE'), f:IsEventRegistered('BAG_UPDATE'), f:IsEventRegistered('PLAYER_LOGIN'))",
      "f:UnregisterEvent('BAG_UPDATE')",
      "print(f:IsEventRegistered('BAG_UPDATE'))",
      "f:RegisterAllEvents()",
      "print(f:IsEventRegistered('ANYTHING'))",
      "f:UnregisterAllEvents()",
      "print(f:IsEventRegistered('ANYTHING'))",
    );
    expect(session.printed).toEqual(["true true false", "false", "true", "false"]);
  });

  it("dispatches in registration order and an erroring handler does not stop the next frame", async () => {
    const session = await run(
      "local first, second, all = CreateFrame('Frame', 'First'), CreateFrame('Frame', 'Second'), CreateFrame('Frame', 'All')",
      "all:RegisterAllEvents()",
      "second:RegisterEvent('PLAYER_LOGIN')",
      "first:RegisterEvent('PLAYER_LOGIN')",
      "first:SetScript('OnEvent', function(self, event) print(self:GetName(), event) end)",
      "second:SetScript('OnEvent', function(self, event) error('second failed on ' .. event) end)",
      "all:SetScript('OnEvent', function(self, event) if event == 'PLAYER_LOGIN' then print(self:GetName(), event) end end)",
    );
    expect(session.printed).toEqual(["First PLAYER_LOGIN", "All PLAYER_LOGIN"]);
    expect(session.result().errors).toMatchObject([{ message: "MyAddon/Core.lua:6: second failed on PLAYER_LOGIN", phase: "event" }]);
  });

  it("does not deliver an event to a frame without an OnEvent script", async () => {
    const session = await run("local f = CreateFrame('Frame')", "f:RegisterEvent('PLAYER_LOGIN')");
    expect(session.result().errors).toEqual([]);
  });
});

describe("timers", () => {
  it("runs a zero-delay C_Timer.After callback before the snapshot", async () => {
    const session = await run(
      "local f = CreateFrame('Frame', 'Late')",
      "f:Hide()",
      "C_Timer.After(0, function(...) print('after', select('#', ...)) f:Show() end)",
    );
    const result = session.result();
    expect(session.printed).toEqual(["after 0"]);
    expect(named(result.snapshot.nodes, "Late")?.visible).toBe(true);
  });

  it("fires timers in due order on the host clock and moves GetTime with it", async () => {
    const session = await run(
      "print(GetTime(), GetTimePreciseSec())",
      "C_Timer.After(2, function() print('two', GetTime()) end)",
      "C_Timer.After(1, function() print('one') end)",
      "local timer = C_Timer.NewTimer(1, function(self) print('timer', self:IsCancelled()) end)",
      "local cancelled = C_Timer.NewTimer(1, function() print('never') end)",
      "cancelled:Cancel()",
      "print(cancelled:IsCancelled(), timer:IsCancelled())",
    );
    expect(session.printed).toEqual([`${START_TIME} ${START_TIME}`, "true false"]);
    session.advance(1);
    session.advance(1);
    expect(session.printed.slice(2)).toEqual(["one", "timer false", `two ${START_TIME + FIRST_FRAME_SECONDS + 2}`]);
  });

  it("repeats a ticker for its iterations, once per frame, and stops it on Cancel", async () => {
    const session = await run(
      "local count = 0",
      "C_Timer.NewTicker(1, function(self) count = count + 1 print('limited', count) end, 2)",
      "local forever = C_Timer.NewTicker(0, function(self) print('forever') if count == 2 then self:Cancel() end end)",
    );
    session.advance(1);
    session.advance(1);
    session.advance(1);
    session.advance(1);
    expect(session.printed).toEqual(["forever", "forever", "limited 1", "forever", "limited 2", "forever"]);
  });

  it("records a timer error with phase timer and rejects bad arguments", async () => {
    const session = await run("C_Timer.After(0, function() error('tick failed') end)", "C_Timer.After('soon')");
    expect(session.result().errors).toMatchObject([
      { message: "MyAddon/Core.lua:2: Usage: C_Timer.After(seconds, callback)", call: "After", phase: "load" },
      { message: "MyAddon/Core.lua:1: tick failed", phase: "timer" },
    ]);
  });
});

describe("environment", () => {
  it("captures print output, joining arguments with spaces through tostring", async () => {
    const session = await run("print('a', 1, nil, true)", "print()");
    expect(session.printed).toEqual(["a 1 nil true", ""]);
  });

  it("records errors that reach the error handler", async () => {
    const session = await run("securecall(function() error('quiet failure') end)", "print('continued')");
    expect(session.printed).toEqual(["continued"]);
    expect(session.result().errors).toMatchObject([
      { message: "MyAddon/Core.lua:1: quiet failure", file: "MyAddon/Core.lua", line: 1, call: null, phase: "load" },
    ]);
  });
});
