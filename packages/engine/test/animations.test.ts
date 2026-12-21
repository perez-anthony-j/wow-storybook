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

function run(lines: readonly string[]) {
  return startPreview({
    lua,
    files: memoryFiles({ "MyAddon/MyAddon.toc": "Core.lua", "MyAddon/Core.lua": lines.join("\n") }),
    measurer: fakeTextMeasurer,
    addon: "MyAddon",
    story: null,
  });
}

function load(files: Record<string, string>) {
  const toc = Object.keys(files).join("\n");
  const prefixed = Object.fromEntries(Object.entries(files).map(([path, text]) => [`MyAddon/${path}`, text]));
  return startPreview({ lua, files: memoryFiles({ "MyAddon/MyAddon.toc": toc, ...prefixed }), measurer: fakeTextMeasurer, addon: "MyAddon", story: null });
}

describe("animation groups from Lua", () => {
  it("creates groups and animations of each type that keep what they are given", async () => {
    const session = await run([
      "local f = CreateFrame('Frame', 'Owner', UIParent)",
      "local tex = f:CreateTexture()",
      "local group = f:CreateAnimationGroup('OwnerPulse')",
      "print(group:GetObjectType(), group:IsObjectType('ScriptObject'), group:GetParent() == f, group:GetName(), OwnerPulse == group)",
      "local fade = group:CreateAnimation('Alpha')",
      "fade:SetFromAlpha(1) fade:SetToAlpha(0.2) fade:SetDuration(0.5) fade:SetStartDelay(0.1) fade:SetEndDelay(0.2) fade:SetOrder(2) fade:SetSmoothing('IN_OUT')",
      "print(fade:GetObjectType(), fade:IsObjectType('Animation'), fade:GetFromAlpha(), fade:GetToAlpha(), fade:GetDuration(), fade:GetStartDelay(), fade:GetEndDelay(), fade:GetOrder(), fade:GetSmoothing())",
      "print(fade:GetParent() == group, fade:GetRegionParent() == f, fade:GetTarget() == f)",
      "fade:SetTarget(tex)",
      "print(fade:GetTarget() == tex)",
      "local move = group:CreateAnimation('Translation')",
      "move:SetOffset(10, -5) move:SetDuration(1)",
      "print(move:GetOffset())",
      "local spin = group:CreateAnimation('Rotation')",
      "spin:SetDegrees(90) spin:SetOrigin('TOPLEFT', 2, 3)",
      "print(spin:GetDegrees(), spin:GetOrigin())",
      "local grow = group:CreateAnimation('Scale')",
      "grow:SetScaleFrom(0.5, 0.5) grow:SetScaleTo(2, 3)",
      "print(grow:GetScaleFrom()) print(grow:GetScaleTo())",
      "print(select('#', group:GetAnimations()), (group:GetAnimations()) == fade, group:GetDuration())",
      "group:SetLooping('REPEAT') group:SetToFinalAlpha(true)",
      "print(group:GetLooping(), group:IsSetToFinalAlpha(), select('#', f:GetAnimationGroups()))",
      "print(pcall(group.CreateAnimation, group, 'Wobble'))",
      "print(pcall(group.SetLooping, group, 'SOMETIMES'))",
    ]);
    expect(session.result().errors).toEqual([]);
    expect(session.printed.slice(0, 10)).toEqual([
      "AnimationGroup true true OwnerPulse true",
      "Alpha true 1 0.2 0.5 0.1 0.2 2 IN_OUT",
      "true true true",
      "true",
      "10 -5",
      "90 TOPLEFT 2 3",
      "0.5 0.5",
      "2 3",
      "4 true 1.8",
      "REPEAT true 1",
    ]);
    expect(session.printed[10]).toMatch(/^false\s.*Wobble/);
    expect(session.printed[11]).toMatch(/^false\s.*SetLooping/);
  });

  it("does not play: Play leaves the frame as it was, IsPlaying stays false and no script runs", async () => {
    const session = await run([
      "local f = CreateFrame('Frame', nil, UIParent)",
      "local group = f:CreateAnimationGroup()",
      "local fade = group:CreateAnimation('Alpha')",
      "fade:SetFromAlpha(1) fade:SetToAlpha(0) fade:SetDuration(0)",
      "group:SetToFinalAlpha(true)",
      "group:SetScript('OnPlay', function() print('played') end)",
      "group:SetScript('OnFinished', function() print('finished') end)",
      "fade:SetScript('OnFinished', function() print('fade finished') end)",
      "group:Play()",
      "print(f:GetAlpha(), group:IsPlaying(), group:IsDone(), group:IsPaused(), fade:IsPlaying())",
      "group:Restart() group:Pause() group:Finish() group:Stop() f:StopAnimating()",
      "print(f:GetAlpha(), group:IsPlaying(), type(group:GetScript('OnFinished')), group:HasScript('OnLoop'), fade:HasScript('OnLoop'))",
    ]);
    expect(session.result().errors).toEqual([]);
    expect(session.printed).toEqual(["1 false false false false", "1 false function true false"]);
  });
});

describe("animation groups from XML", () => {
  it("creates the groups under <Animations> with their keys, values, targets and scripts", async () => {
    const session = await load({
      "Anim.xml": `<Ui>
        <Script>function PulseFinished() end</Script>
        <Frame name="Glow" parent="UIParent">
          <Layers><Layer><Texture parentKey="Icon"/></Layer></Layers>
          <Animations>
            <AnimationGroup name="$parentPulse" parentKey="Pulse" looping="BOUNCE" setToFinalAlpha="true">
              <Alpha parentKey="Fade" childKey="Icon" duration="0.5" order="2" fromAlpha="1" toAlpha="0" startDelay="0.1" smoothing="OUT"/>
              <Rotation degrees="45"><Origin point="BOTTOM"><Offset x="1" y="2"/></Origin></Rotation>
              <Translation offsetX="5" offsetY="6"/>
              <Scale fromScaleX="0.5" fromScaleY="0.25" toScaleX="1" toScaleY="2"/>
              <KeyValues><KeyValue key="speed" value="3" type="number"/></KeyValues>
              <Scripts>
                <OnLoad>self.loaded = true</OnLoad>
                <OnFinished function="PulseFinished"/>
              </Scripts>
            </AnimationGroup>
          </Animations>
        </Frame>
      </Ui>`,
    });
    expect(session.result().errors).toEqual([]);
    const values = (code: string) => lua.run(code, "=check").values;
    expect(values("return Glow.Pulse == GlowPulse, Glow.Pulse:GetLooping(), Glow.Pulse:IsSetToFinalAlpha(), Glow.Pulse.speed, Glow.Pulse.loaded")).toEqual([true, "BOUNCE", true, 3, true]);
    expect(values("local a = Glow.Pulse.Fade return a:GetTarget() == Glow.Icon, a:GetDuration(), a:GetOrder(), a:GetFromAlpha(), a:GetToAlpha(), a:GetStartDelay(), a:GetSmoothing()")).toEqual([
      true,
      0.5,
      2,
      1,
      0,
      0.1,
      "OUT",
    ]);
    expect(values("local r = select(2, Glow.Pulse:GetAnimations()) return r:GetObjectType(), r:GetDegrees(), r:GetOrigin()")).toEqual(["Rotation", 45, "BOTTOM", 1, 2]);
    expect(values("local t = select(3, Glow.Pulse:GetAnimations()) return t:GetOffset()")).toEqual([5, 6]);
    expect(values("local s = select(4, Glow.Pulse:GetAnimations()) local a, b = s:GetScaleFrom() local c, d = s:GetScaleTo() return a, b, c, d")).toEqual([0.5, 0.25, 1, 2]);
    expect(values("return Glow.Pulse:GetScript('OnFinished') == PulseFinished, Glow.Pulse:IsPlaying()")).toEqual([true, false]);
    expect(session.result().notModelled).toEqual([{ what: "animation playback", file: "MyAddon/Anim.xml", line: 6, count: 1 }]);
  });

  it("applies animation group templates before the group's own animations", async () => {
    const session = await load({
      "Anim.xml": `<Ui>
        <AnimationGroup name="FadeTemplate" virtual="true" looping="REPEAT">
          <Alpha parentKey="Out" fromAlpha="1" toAlpha="0" duration="1"/>
        </AnimationGroup>
        <Frame name="Faded" parent="UIParent">
          <Animations>
            <AnimationGroup parentKey="Fade" inherits="FadeTemplate"><Translation parentKey="Slide" offsetX="3" offsetY="0"/></AnimationGroup>
            <AnimationGroup parentKey="Lost" inherits="NoSuchAnimTemplate"/>
          </Animations>
        </Frame>
      </Ui>`,
    });
    expect(lua.run("local g = Faded.Fade return g:GetLooping(), select('#', g:GetAnimations()), (g:GetAnimations()) == g.Out, g.Slide:GetOffset()", "=c").values).toEqual(["REPEAT", 2, true, 3, 0]);
    expect(session.result().errors.map((error) => error.message)).toEqual([expect.stringContaining('Couldn\'t find inherited node "NoSuchAnimTemplate"')]);
  });

  it("reports a childKey that names nothing", async () => {
    const session = await load({
      "Anim.xml": `<Ui><Frame name="Lonely" parent="UIParent"><Animations><AnimationGroup><Alpha childKey="Missing"/></AnimationGroup></Animations></Frame></Ui>`,
    });
    expect(session.result().errors.map((error) => error.message)).toEqual([expect.stringContaining('childKey "Missing" does not exist')]);
  });
});
