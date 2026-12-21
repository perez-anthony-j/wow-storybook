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
    expect(report.overlaps).toHaveLength(1);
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
    expect(text).toContain('FontString "Hello" (MyAddonFrame > FontString "Hello") overlaps');
  });

  it("rounds rects and marks unresolved nodes", () => {
    expect(text).toContain("MyAddonFrame Frame 0,0 500.12x400");
    expect(text).toContain("Frame#4 Frame no rect [unresolved]");
  });

  it("collapses a hidden subtree to one line with a count", () => {
    expect(text).toContain("Hidden Frame [hidden, 2 nodes]");
    expect(text).not.toContain("Frame#6");
  });
});
