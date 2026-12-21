import { LayoutReportSchema } from "@wow-storybook/contracts";
import { describe, expect, it } from "vitest";
import { buildReport, formatReport } from "../src/index.ts";
import { label, node, rect, snapshot } from "./fixtures.ts";

const error = {
  message: "attempt to index nil",
  file: "Main.lua",
  line: 12,
  call: "CreateFrame",
  stack: null,
  phase: "story" as const,
};

const build = () =>
  buildReport({
    addon: "MyAddon",
    story: "main",
    clientBuild: "11.0.0",
    errors: [error],
    notModelled: [],
    snapshot: snapshot(
      node(1, { name: "MyAddonFrame", rect: rect(0, 0, 500.123, 400) }),
      label(2, 1, rect(10, 10, 100, 20), "Hello"),
      label(3, 1, rect(50, 15, 100, 20), "World"),
      node(4, { parentId: 1 }),
      node(5, { name: "Hidden", parentId: 1, visible: false, shown: false, rect: rect(0, 0, 1, 1) }),
      node(6, { parentId: 5, visible: false }),
    ),
  });

describe("buildReport", () => {
  it("validates against the schema", () => {
    const report = build();
    expect(LayoutReportSchema.parse(report)).toEqual(report);
    expect(report.overlaps).toEqual([{ a: 2, b: 3, intersection: rect(50, 15, 60, 15) }]);
    expect(report.unresolved).toEqual([4]);
  });
});

describe("formatReport", () => {
  const text = formatReport(build());

  it("lists errors before the tree", () => {
    expect(text.indexOf("attempt to index nil at Main.lua:12 call=CreateFrame phase=story")).toBeGreaterThan(-1);
    expect(text.indexOf("attempt to index nil")).toBeLessThan(text.indexOf("Frame tree"));
  });

  it("names overlapping nodes with paths", () => {
    expect(text.split("\n")).toContain(
      '- FontString "Hello" (MyAddonFrame > FontString "Hello") overlaps FontString "World" (MyAddonFrame > FontString "World") at 50,15 60x15',
    );
  });

  it("rounds rects and marks unresolved nodes", () => {
    const lines = text.split("\n");
    expect(lines).toContain("MyAddonFrame Frame 0,0 500.12x400");
    expect(lines).toContain("  Frame#4 Frame no rect [unresolved]");
  });

  it("collapses a hidden subtree to one line with a count", () => {
    expect(text.split("\n")).toContain("  Hidden Frame [hidden, 2 nodes]");
    expect(text).not.toContain("Frame#6");
  });
});

describe("formatReport labels", () => {
  const textReport = (nodeText: string): string[] =>
    formatReport(
      buildReport({
        addon: "A",
        story: "s",
        clientBuild: null,
        errors: [],
        notModelled: [],
        snapshot: snapshot(label(1, null, rect(0, 0, 10, 10), nodeText)),
      }),
    ).split("\n");

  it("strips WoW escapes and collapses whitespace", () => {
    expect(textReport("|cffff0000Red|r|nsecond||pipe |Hitem:1|h[Link]|h|TIcon:16|t\n\n end|A:x:1:1|a")).toContain(
      'FontString "Red second|pipe [Link] end" FontString 0,0 10x10',
    );
  });

  it("truncates to 40 characters with an ellipsis", () => {
    const long = "abcdefghij".repeat(5);
    expect(textReport(long)).toContain(`FontString "${long.slice(0, 39)}…" FontString 0,0 10x10`);
  });

  it("falls back to the id when the text is only escapes", () => {
    expect(textReport("|cff00ff00|r")).toContain("FontString#1 FontString 0,0 10x10");
  });
});

describe("formatReport cascades", () => {
  const cascade = formatReport(
    buildReport({
      addon: "A",
      story: "s",
      clientBuild: null,
      errors: [],
      notModelled: [],
      snapshot: snapshot(
        node(1, { name: "Clipper", clipsChildren: true, rect: rect(100, 100, 200, 200) }),
        node(2, { name: "Inner", parentId: 1, rect: rect(250, 150, 100, 50) }),
        node(3, { parentId: 2, rect: rect(260, 160, 50, 20) }),
        node(4, { name: "Lost", rect: rect(0, 0, 5, 5) }),
        node(5, { parentId: 4 }),
        node(6, { parentId: 5 }),
        node(7, { parentId: 5, visible: false }),
      ),
    }),
  ).split("\n");

  it("says how many descendants a clipped line stands for", () => {
    expect(cascade).toContain("- Inner (Clipper > Inner) clipped by Clipper (Clipper), visible 250,150 50x50, 1 descendant clipped the same way");
    expect(cascade).toContain("Clipped (1):");
  });

  it("says how many descendants an unresolved line stands for", () => {
    expect(cascade).toContain("  Frame#5 Frame no rect [unresolved, 1 descendant also without a rect]");
    expect(cascade).toContain("Frame tree (7 nodes, 1 unresolved):");
  });
});

describe("formatReport not modelled", () => {
  const entry = (what: string, file: string | null, line: number | null, count = 1) => ({ what, file, line, count });
  const lines = (notModelled: ReturnType<typeof entry>[]): string[] =>
    formatReport(buildReport({ addon: "A", story: "s", clientBuild: null, errors: [], notModelled, snapshot: snapshot(node(1, {})) })).split("\n");

  it("prints a section after Clipped, one line per entry with a count when above one", () => {
    const text = lines([entry("<Animations>", "A/X.xml", 4, 3), entry("<Gradient>", "A/Y.xml", 9)]);
    expect(text).toContain("Not modelled (2):");
    expect(text).toContain("- <Animations> at A/X.xml:4 x3");
    expect(text).toContain("- <Gradient> at A/Y.xml:9");
    expect(text.indexOf("Clipped (0):")).toBeLessThan(text.indexOf("Not modelled (2):"));
    expect(text.indexOf("Not modelled (2):")).toBeLessThan(text.findIndex((line) => line.startsWith("Frame tree")));
  });

  it("prints a heading with no lines when nothing is not modelled", () => {
    expect(lines([])).toContain("Not modelled (0):");
  });

  it("prints the same description once with the number of places above five", () => {
    const five = Array.from({ length: 5 }, (_, index) => entry("<Animations>", `A/${index}.xml`, 1));
    expect(lines(five).filter((line) => line.startsWith("- <Animations>"))).toHaveLength(5);
    const six = [...five, entry("<Animations>", "A/5.xml", 1, 2), entry("<Gradient>", "A/G.xml", 2)];
    const text = lines(six);
    expect(text).toContain("- <Animations> in 6 places x7");
    expect(text).toContain("- <Gradient> at A/G.xml:2");
    expect(text.filter((line) => line.startsWith("- <Animations>"))).toHaveLength(1);
  });

  it("omits an unknown location", () => {
    expect(lines([entry("frame type Model", null, null)])).toContain("- frame type Model");
  });
});

describe("formatReport client code", () => {
  const clientError = (message: string, file: string, line: number) => ({ message, file, line, call: null, stack: null, phase: "load" as const });
  const report = (client?: Parameters<typeof buildReport>[0]["client"]) =>
    buildReport({ addon: "A", story: "s", clientBuild: null, errors: [], notModelled: [], snapshot: snapshot(node(1, {})), ...(client === undefined ? {} : { client }) });

  it("prints a section after Not modelled with the client's errors, the same error once with a count", () => {
    const text = formatReport(
      report({
        addons: ["Blizzard_One", "Blizzard_Two"],
        errors: [clientError("__client__/one/a.lua:3: broke", "__client__/one/a.lua", 3), clientError("__client__/one/a.lua:3: broke", "__client__/one/a.lua", 3), clientError("other", "__client__/two/b.lua", 1)],
        notModelled: [{ what: "<Animations>", file: "__client__/one/a.xml", line: 1, count: 4 }],
      }),
    ).split("\n");
    expect(text).toContain("Client code (2 addons, 3 errors, 1 not modelled):");
    expect(text).toContain("- __client__/one/a.lua:3: broke at __client__/one/a.lua:3 phase=load x2");
    expect(text).toContain("- other at __client__/two/b.lua:1 phase=load");
    expect(text.indexOf("Not modelled (0):")).toBeLessThan(text.indexOf("Client code (2 addons, 3 errors, 1 not modelled):"));
    expect(text.indexOf("Client code (2 addons, 3 errors, 1 not modelled):")).toBeLessThan(text.findIndex((line) => line.startsWith("Frame tree")));
  });

  it("prints the ten most frequent client errors and how many others there are", () => {
    const errors = Array.from({ length: 12 }, (_, index) => clientError(`e${index}`, "__client__/one/a.lua", index + 1));
    const text = formatReport(report({ addons: ["Blizzard_One"], errors: [...errors, clientError("e11", "__client__/one/a.lua", 12)], notModelled: [] })).split("\n");
    const listed = text.slice(text.indexOf("Client code (1 addon, 13 errors, 0 not modelled):") + 1, text.findIndex((line) => line.startsWith("Frame tree")) - 1);
    expect(listed).toEqual([
      "- e11 at __client__/one/a.lua:12 phase=load x2",
      ...Array.from({ length: 9 }, (_, index) => `- e${index} at __client__/one/a.lua:${index + 1} phase=load`),
      "- 2 more, in the JSON report",
    ]);
  });

  it("lists every client error that addon code led to with the addon line it came from", () => {
    const stack = "\t__client__/one/a.lua:3: in function 'Helper'\n\t__fakes__/Util.lua:8: in function <__fakes__/Util.lua:6>\n\tA/Core.lua:7: in main chunk";
    const text = formatReport(
      report({
        addons: ["Blizzard_One"],
        errors: [
          { ...clientError("__client__/one/a.lua:3: broke", "__client__/one/a.lua", 3), stack },
          { ...clientError("__client__/one/a.lua:3: broke", "__client__/one/a.lua", 3), stack },
          clientError('A/Core.lua:9: <Frame> mixin "M" is not a table', "A/Core.lua", 9),
          { ...clientError("__client__/one/b.lua:1: alone", "__client__/one/b.lua", 1), stack: "\t__client__/one/b.lua:1: in main chunk" },
        ],
        notModelled: [],
      }),
    ).split("\n");
    const start = text.indexOf("Client errors the addon's code led to (3):");
    expect(start).toBeGreaterThan(text.indexOf("Client code (1 addon, 4 errors, 0 not modelled):"));
    expect(text.slice(start + 1, start + 3)).toEqual([
      "- __client__/one/a.lua:3: broke at __client__/one/a.lua:3 phase=load from A/Core.lua:7 x2",
      '- A/Core.lua:9: <Frame> mixin "M" is not a table at A/Core.lua:9 phase=load from A/Core.lua:9',
    ]);
  });

  it("prints no section without client code", () => {
    expect(formatReport(report())).not.toContain("Client code");
  });
});
