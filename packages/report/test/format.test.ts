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
