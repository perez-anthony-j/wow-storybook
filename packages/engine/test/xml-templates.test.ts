import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import {
  parseXml,
  planXmlLoad,
  readUi,
  TemplateRegistry,
  type FrameDefinition,
  type LoadStep,
  type RegionDefinition,
  type Resolved,
  type ScriptDefinition,
  type UiEntry,
  type WidgetChild,
} from "../src/xml/index.ts";
import { fixtureAddon, memoryFiles } from "./fixtures/files.ts";

const FILE = "Templates/Templates.xml";

let entries: readonly UiEntry[];
let registry: TemplateRegistry;

beforeAll(async () => {
  const text = await readFile(join(import.meta.dirname, "fixtures/xml/Templates.xml"), "utf8");
  ({ entries } = readUi(parseXml(FILE, text)).ui);
  registry = new TemplateRegistry();
  for (const entry of entries) {
    if (entry.kind !== "frame" && entry.kind !== "texture" && entry.kind !== "fontString") continue;
    const { name } = entry;
    if (name !== null && (entry.virtual || (entry.kind === "frame" && entry.intrinsic))) registry.register({ ...entry, name });
  }
});

function frameEntry(name: string): FrameDefinition {
  const entry = entries.find((candidate) => candidate.kind === "frame" && candidate.name === name);
  if (entry?.kind !== "frame") throw new Error(`no frame ${name}`);
  return entry;
}

function resolve(name: string): Resolved<FrameDefinition> {
  return registry.resolveFrame(frameEntry(name));
}

function actions(scripts: readonly ScriptDefinition[]): Array<[string, string[]]> {
  return scripts.map((script) => [script.handler, script.actions.map((action) => (action.kind === "body" ? action.source : `${action.kind}:${action.name}`))]);
}

function texture(child: WidgetChild | undefined): RegionDefinition {
  if (child?.kind !== "texture") throw new Error(`expected a texture, got ${child?.kind}`);
  return child.definition;
}

describe("TemplateRegistry lookup", () => {
  it("finds templates without regard to case and lets a later one replace an earlier one", () => {
    expect(registry.get("BASETEMPLATE")?.name).toBe("BaseTemplate");
    expect(registry.get("nosuchtemplate")).toBeNull();
    const local = new TemplateRegistry();
    const extra = { ...frameEntry("ExtraTemplate"), name: "SHARED" };
    local.register({ ...frameEntry("BaseTemplate"), name: "Shared" });
    local.register(extra);
    expect(local.get("shared")).toBe(extra);
  });
});

describe("TemplateRegistry resolution", () => {
  it("applies templates left to right, then the element: attributes override, lists append, mixins accumulate", () => {
    const { definition, problems } = resolve("Leaf");
    expect(problems).toEqual([]);
    expect(definition).toMatchObject({ kind: "frame", type: "Button", name: "Leaf", virtual: false, inherits: [] });
    expect(definition.mixins).toEqual(["BaseMixin", "ExtraMixin", "LeafMixin"]);
    expect(definition.properties).toEqual({ hidden: true, alpha: 1, frameStrata: "LOW" });
    expect([...definition.extraAttributes]).toEqual([
      ["customA", "extra"],
      ["customB", "extra"],
    ]);
    expect(definition.size).toEqual({ x: 120, y: 60 });
    expect(definition.anchors.map((anchor) => anchor.point)).toEqual(["TOPLEFT", "BOTTOMRIGHT", "CENTER"]);
    expect(definition.keyValues.map((keyValue) => keyValue.value)).toEqual(["base", "extra"]);
    expect(definition.frames.map((frame) => frame.properties.parentKey)).toEqual(["BaseChild", "ExtraChild", "OwnChild"]);
  });

  it("resolves children against their own templates", () => {
    const { definition } = resolve("Leaf");
    expect(definition.frames[2]).toMatchObject({ inherits: [], size: { x: 5, y: 5 } });
    expect(definition.layers[0]?.regions[0]).toMatchObject({
      kind: "texture",
      inherits: [],
      properties: { parentKey: "Bg", file: "fill" },
      color: { kind: "rgba", r: 1, g: 1, b: 1, a: 1 },
    });
  });

  it("merges widget children of the same element name", () => {
    const { definition } = resolve("Leaf");
    expect(texture(definition.widgetChildren.get("NormalTexture")).properties).toEqual({ atlas: "base-normal", file: "extra-normal", alphaMode: "BLEND" });
  });

  it("replaces script handlers unless inherit prepends or appends the inherited actions", () => {
    expect(actions(resolve("Leaf").definition.scripts)).toEqual([
      ["OnLoad", ["function:Leaf_OnLoad", "method:OnLoad", "function:Extra_OnLoad"]],
      ["OnShow", ["function:Extra_OnShow"]],
      ["OnHide", ["function:Base_OnHide", "function:Leaf_OnHide"]],
      ["OnEvent", ["function:Leaf_OnEvent"]],
    ]);
    expect(resolve("Leaf").definition.scripts.every((script) => script.inherit === null)).toBe(true);
  });

  it("applies a template's own templates before it", () => {
    const { definition, problems } = resolve("Deep");
    expect(problems).toEqual([]);
    expect(definition.properties).toMatchObject({ alpha: 0.6, hidden: true });
    expect(actions(definition.scripts).find(([handler]) => handler === "OnShow")).toEqual(["OnShow", ["function:Middle_OnShow", "function:Base_OnShow", "function:Deep_OnShow"]]);
  });

  it("applies a registered intrinsic first and takes its widget type", () => {
    const { definition, problems } = resolve("UsesFancy");
    expect(problems).toEqual([]);
    expect(definition).toMatchObject({ type: "Button", name: "UsesFancy", intrinsic: false, size: { x: 5, y: 5 }, mixins: ["FancyMixin"] });
    expect(actions(definition.scripts)).toEqual([
      ["OnLoad", ["method:FancyOnLoad"]],
      ["OnLoad", ["method:OnLoad"]],
    ]);
    expect(definition.scripts.map((script) => script.intrinsicOrder)).toEqual(["precall", null]);
  });

  it("takes a font string's inherited names that are not templates as its font object", () => {
    const { definition, problems } = resolve("WithLabel");
    expect(problems).toEqual([]);
    expect(definition.layers[0]?.regions[0]).toMatchObject({
      kind: "fontString",
      fontObject: "SomeFontObject",
      mixins: ["LabelMixin"],
      properties: { parentKey: "Label", text: "Hi", justifyH: "LEFT" },
      color: { kind: "rgba", r: 0.5, g: 0.5, b: 0.5, a: 1 },
    });
    expect(definition.widgetChildren.get("ButtonText")).toMatchObject({ kind: "fontString", definition: { fontObject: null, properties: { justifyH: "LEFT" } } });
  });

  it("resolves a region on its own", () => {
    const [entry] = readUi(parseXml("Inline.xml", `<Ui><Texture inherits="filltemplate" alpha="0.5"/></Ui>`)).ui.entries;
    if (entry?.kind !== "texture") throw new Error("expected a texture");
    expect(registry.resolveRegion(entry)).toEqual({
      definition: expect.objectContaining({ properties: { file: "fill", alpha: 0.5 }, color: { kind: "rgba", r: 1, g: 1, b: 1, a: 1 } }),
      problems: [],
    });
  });

  it("reports unknown templates by element and file, and still applies the rest", () => {
    const { definition, problems } = resolve("Orphan");
    expect(problems.map((problem) => problem.message)).toEqual([`${FILE}:89: Couldn't find inherited node "MissingTemplate" for <Frame name="Orphan">`]);
    expect(problems[0]).toMatchObject({ file: FILE, line: 89 });
    expect(definition.mixins).toEqual(["BaseMixin"]);
  });

  it("reports templates of the wrong kind", () => {
    expect(resolve("Confused").problems.map((problem) => problem.message)).toEqual([
      `${FILE}:90: <Frame name="Confused"> inherits "FillTemplate", which is a <Texture>, not a frame template`,
      `${FILE}:90: <Frame name="Confused"> inherits "LabelTemplate", which is a <FontString>, not a frame template`,
    ]);
  });

  it("reports inheritance cycles, including through children, instead of recursing", () => {
    expect(resolve("CycleA").problems.map((problem) => problem.message)).toEqual([`${FILE}:81: Inheritance cycle CycleA -> CycleB -> CycleA for <Frame name="CycleB">`]);
    expect(resolve("Selfish").problems.map((problem) => problem.message)).toEqual([`${FILE}:82: Inheritance cycle Selfish -> Selfish for <Frame name="Selfish">`]);
    const nest = resolve("Nest");
    expect(nest.problems.map((problem) => problem.message)).toEqual([`${FILE}:85: Inheritance cycle Nest -> Nest for <Frame>`]);
    expect(nest.definition.frames.map((frame) => frame.properties.parentKey)).toEqual(["Inner"]);
  });
});

async function planFixture(): Promise<Record<string, string>> {
  const files = await fixtureAddon("xml/PlanAddon");
  return Object.fromEntries(Object.entries(files).map(([path, text]) => [path.replace(/^xml\//, ""), text]));
}

function summary(step: LoadStep): string {
  switch (step.kind) {
    case "lua":
      return `lua ${step.path}`;
    case "inlineScript":
      return `inline ${step.at.file}:${step.at.line} ${step.source.trim()}`;
    case "template":
    case "font":
      return `${step.kind} ${step.definition.name}`;
    case "frame":
      return `frame ${step.definition.name ?? ""}`;
  }
}

describe("planXmlLoad", () => {
  it("lists steps in document order, following includes and script files relative to each file without regard to case", async () => {
    const plan = await planXmlLoad(memoryFiles(await planFixture()), "PlanAddon/planaddon.XML");
    expect(plan.steps.map(summary)).toEqual([
      "lua PlanAddon/init.lua",
      "lua PlanAddon/Widgets/Widgets.lua",
      "template PlanWidgetTemplate",
      "template PlanIconTemplate",
      "frame PlanFrame",
      "inline PlanAddon/PlanAddon.xml:5 PlanInline = true",
      "font PlanFont",
      "lua PlanAddon/After.lua",
    ]);
    expect(plan.steps[0]).toEqual({ kind: "lua", path: "PlanAddon/init.lua", source: "PlanInit = true\n" });
  });

  it("reports missing files and malformed includes, and keeps going", async () => {
    const plan = await planXmlLoad(memoryFiles(await planFixture()), "PlanAddon/PlanAddon.xml");
    expect(plan.problems).toEqual([
      { message: "PlanAddon/PlanAddon.xml:9: Couldn't open PlanAddon/Missing.xml", file: "PlanAddon/PlanAddon.xml", line: 9 },
      { message: "PlanAddon/PlanAddon.xml:10: Couldn't open PlanAddon/Gone.lua", file: "PlanAddon/PlanAddon.xml", line: 10 },
      { message: "PlanAddon/Broken.xml:3:1: expected </Frame>, found </Ui>", file: "PlanAddon/Broken.xml", line: 3 },
    ]);
  });

  it("gives steps the loader can run in order: templates exist before the frames that use them", async () => {
    const plan = await planXmlLoad(memoryFiles(await planFixture()), "PlanAddon/PlanAddon.xml");
    const local = new TemplateRegistry();
    const resolved: Resolved<FrameDefinition>[] = [];
    for (const step of plan.steps) {
      if (step.kind === "template") local.register(step.definition);
      if (step.kind === "frame") resolved.push(local.resolveFrame(step.definition));
    }
    expect(resolved.map(({ problems }) => problems)).toEqual([[]]);
    expect(resolved[0]?.definition.layers[0]?.regions[0]).toMatchObject({ properties: { parentKey: "Icon", file: "Interface\\Icons\\Plan" } });
  });

  it("reports a missing entry file at its own name without a line", async () => {
    expect(await planXmlLoad(memoryFiles({}), "PlanAddon/Nope.xml")).toEqual({
      steps: [],
      problems: [{ message: "Couldn't open PlanAddon/Nope.xml", file: "PlanAddon/Nope.xml", line: null }],
      unrecognised: [],
    });
  });

  it("reports includes and script files outside the addon folder without asking for them", async () => {
    const files = memoryFiles({
      "Out/Out.xml": `<Ui>\n<Include file="..\\..\\x.xml"/>\n<Script file="..\\Other\\y.lua"/>\n<Script file="ok.lua"/>\n</Ui>`,
      "Out/ok.lua": "Ok = true",
    });
    const asked: string[] = [];
    const scoped = {
      list: (prefix: string) => {
        asked.push(prefix);
        return prefix === "Out/" ? files.list(prefix) : Promise.reject(new Error(`refused ${prefix}`));
      },
      readText: (path: string) => (path.startsWith("Out/") ? files.readText(path) : Promise.reject(new Error(`refused ${path}`))),
    };
    const plan = await planXmlLoad(scoped, "Out/Out.xml");
    expect(plan.problems).toEqual([
      { message: "Out/Out.xml:2: Couldn't open x.xml", file: "Out/Out.xml", line: 2 },
      { message: "Out/Out.xml:3: Couldn't open Other/y.lua", file: "Out/Out.xml", line: 3 },
    ]);
    expect(plan.steps.map(summary)).toEqual(["lua Out/ok.lua"]);
    expect(asked).toEqual(["Out/"]);
  });

  it("reports include cycles", async () => {
    const plan = await planXmlLoad(
      memoryFiles({
        "Loop/A.xml": `<Ui><Include file="B.xml"/></Ui>`,
        "Loop/B.xml": `<Ui>\n<Include file="a.xml"/></Ui>`,
      }),
      "Loop/A.xml",
    );
    expect(plan.problems.map((problem) => problem.message)).toEqual(["Loop/B.xml:2: Loop/A.xml includes itself through Loop/A.xml -> Loop/B.xml -> Loop/A.xml"]);
  });

  it("reports top-level regions that are not virtual and templates without a name", async () => {
    const plan = await planXmlLoad(
      memoryFiles({ "Odd/Odd.xml": `<Ui>\n<Texture file="x"/>\n<Frame virtual="true"/>\n<Font font="f"/>\n<FontString name="Ok" virtual="true"/>\n</Ui>` }),
      "Odd/Odd.xml",
    );
    expect(plan.steps.map(summary)).toEqual(["template Ok"]);
    expect(plan.problems.map((problem) => problem.message)).toEqual([
      "Odd/Odd.xml:2: <Texture> outside a frame must be virtual",
      "Odd/Odd.xml:3: Virtual <Frame> without a name",
      "Odd/Odd.xml:4: <Font> without a name",
    ]);
  });

  it("passes on what the reader did not recognise", async () => {
    const plan = await planXmlLoad(memoryFiles({ "U/U.xml": `<Ui><Frame name="F" wobble="1"/></Ui>` }), "U/U.xml");
    expect(plan.unrecognised).toEqual([{ element: "Frame", attribute: "wobble", file: "U/U.xml", line: 1 }]);
  });
});
