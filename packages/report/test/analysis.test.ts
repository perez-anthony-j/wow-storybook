import type { FrameNode } from "@wow-storybook/contracts";
import { describe, expect, it } from "vitest";
import { analyzeLayout, clippedDescendantCounts } from "../src/index.ts";
import { label, node, rect, snapshot } from "./fixtures.ts";

describe("analyzeLayout overlaps", () => {
  it("reports two overlapping labels once with a < b", () => {
    const result = analyzeLayout(
      snapshot(
        node(1, { rect: rect(0, 0, 500, 500) }),
        label(3, 1, rect(10, 10, 100, 20)),
        label(2, 1, rect(50, 15, 100, 20)),
      ),
    );
    expect(result.overlaps).toEqual([{ a: 2, b: 3, intersection: rect(50, 15, 60, 15) }]);
  });

  it("ignores a label inside its own parent button", () => {
    const result = analyzeLayout(
      snapshot(
        node(1, { objectType: "Button", mouseEnabled: true, rect: rect(0, 0, 100, 30) }),
        label(2, 1, rect(10, 5, 80, 20)),
      ),
    );
    expect(result.overlaps).toEqual([]);
  });

  it("reports a label overlapping a sibling button", () => {
    const result = analyzeLayout(
      snapshot(
        node(1, { rect: rect(0, 0, 500, 500) }),
        node(2, { objectType: "Button", parentId: 1, mouseEnabled: true, rect: rect(0, 0, 100, 30) }),
        label(3, 1, rect(50, 10, 100, 20)),
      ),
    );
    expect(result.overlaps.map((o) => [o.a, o.b])).toEqual([[2, 3]]);
  });

  it("reports a label inside a sibling button's subtree", () => {
    const result = analyzeLayout(
      snapshot(
        node(1, { rect: rect(0, 0, 500, 500) }),
        node(2, { objectType: "Button", parentId: 1, mouseEnabled: true, rect: rect(0, 0, 100, 30) }),
        label(3, 1, rect(10, 5, 50, 20)),
        label(4, 2, rect(10, 5, 50, 20)),
      ),
    );
    expect(result.overlaps.map((o) => [o.a, o.b])).toEqual([
      [2, 3],
      [3, 4],
    ]);
  });

  it("ignores hidden nodes", () => {
    const result = analyzeLayout(
      snapshot(label(1, null, rect(0, 0, 100, 20)), label(2, null, rect(10, 0, 100, 20), "y", { visible: false, shown: false })),
    );
    expect(result.overlaps).toEqual([]);
  });

  it("ignores ancestor and descendant pairs", () => {
    const result = analyzeLayout(
      snapshot(
        node(1, { mouseEnabled: true, rect: rect(0, 0, 100, 100) }),
        node(2, { parentId: 1, mouseEnabled: true, rect: rect(0, 0, 50, 50) }),
        node(3, { parentId: 2, mouseEnabled: true, rect: rect(0, 0, 20, 20) }),
      ),
    );
    expect(result.overlaps).toEqual([]);
  });

  it("ignores empty labels and plain frames", () => {
    const result = analyzeLayout(
      snapshot(
        label(1, null, rect(0, 0, 100, 20), ""),
        label(2, null, rect(0, 0, 100, 20)),
        node(3, { rect: rect(0, 0, 100, 20) }),
      ),
    );
    expect(result.overlaps).toEqual([]);
  });

  it("ignores edge contact", () => {
    const result = analyzeLayout(snapshot(label(1, null, rect(0, 0, 100, 20)), label(2, null, rect(100, 0, 100, 20))));
    expect(result.overlaps).toEqual([]);
  });
});

describe("analyzeLayout glyph boxes", () => {
  const wideTitle = (overrides: Partial<FrameNode>): FrameNode =>
    label(2, 1, rect(10, 700, 1345, 24), "short", {
      stringWidth: 40,
      stringHeight: 12,
      justifyH: "LEFT",
      justifyV: "MIDDLE",
      ...overrides,
    });
  const closeButton = node(3, { objectType: "Button", parentId: 1, mouseEnabled: true, rect: rect(1320, 700, 24, 24) });
  const parent = node(1, { rect: rect(0, 0, 1365, 768) });

  it("does not report left-justified short text against a far-right button", () => {
    expect(analyzeLayout(snapshot(parent, wideTitle({}), closeButton)).overlaps).toEqual([]);
  });

  it("falls back to the region rect when stringWidth is null", () => {
    const result = analyzeLayout(snapshot(parent, wideTitle({ stringWidth: null }), closeButton));
    expect(result.overlaps).toEqual([{ a: 2, b: 3, intersection: rect(1320, 700, 24, 24) }]);
  });

  const target = (): FrameNode =>
    node(3, { objectType: "Button", mouseEnabled: true, rect: rect(60, 0, 20, 20) });
  const text = (overrides: Partial<FrameNode>): FrameNode =>
    label(2, null, rect(0, 0, 100, 20), "x", { stringWidth: 30, stringHeight: 10, ...overrides });

  it("places the glyph by justifyH and justifyV", () => {
    const cases: Array<[Partial<FrameNode>, ReturnType<typeof rect> | null]> = [
      [{ justifyH: "RIGHT", justifyV: "BOTTOM" }, rect(70, 0, 10, 10)],
      [{ justifyH: "LEFT", justifyV: "TOP" }, null],
      [{ justifyH: "RIGHT", justifyV: "TOP" }, rect(70, 10, 10, 10)],
      [{ justifyH: "CENTER", justifyV: "MIDDLE" }, rect(60, 5, 5, 10)],
      [{ justifyH: null, justifyV: null }, rect(60, 5, 5, 10)],
    ];
    for (const [overrides, expected] of cases) {
      const result = analyzeLayout(snapshot(text(overrides), target()));
      expect(result.overlaps).toEqual(expected === null ? [] : [{ a: 2, b: 3, intersection: expected }]);
    }
  });

  it("clamps a glyph larger than its region to the region", () => {
    const result = analyzeLayout(snapshot(text({ stringWidth: 500, stringHeight: 90 }), target()));
    expect(result.overlaps).toEqual([{ a: 2, b: 3, intersection: rect(60, 0, 20, 20) }]);
  });
});

describe("analyzeLayout strata", () => {
  const button = (strata: FrameNode["strata"]): FrameNode =>
    node(2, { objectType: "Button", strata, mouseEnabled: true, rect: rect(0, 0, 100, 30) });
  const owner = (strata: FrameNode["strata"]): FrameNode => node(1, { strata, rect: rect(0, 0, 500, 500) });

  it("skips pairs whose owning frames are in different strata", () => {
    const result = analyzeLayout(snapshot(owner("LOW"), button("HIGH"), label(3, 1, rect(10, 5, 50, 20))));
    expect(result.overlaps).toEqual([]);
  });

  it("reports pairs in the same stratum", () => {
    const result = analyzeLayout(snapshot(owner("HIGH"), button("HIGH"), label(3, 1, rect(10, 5, 50, 20))));
    expect(result.overlaps).toEqual([{ a: 2, b: 3, intersection: rect(10, 5, 50, 20) }]);
  });

  it("reports pairs when a stratum is unknown", () => {
    const result = analyzeLayout(snapshot(owner(null), button("HIGH"), label(3, 1, rect(10, 5, 50, 20))));
    expect(result.overlaps).toEqual([{ a: 2, b: 3, intersection: rect(10, 5, 50, 20) }]);
  });
});

describe("analyzeLayout clipping", () => {
  it("reports only the topmost node of a subtree clipped by the same clipper", () => {
    const nodes = [
      node(1, { clipsChildren: true, rect: rect(100, 100, 200, 200) }),
      node(2, { parentId: 1, rect: rect(250, 150, 100, 50) }),
      node(3, { parentId: 2, rect: rect(260, 160, 50, 20) }),
      node(4, { parentId: 3, rect: rect(270, 170, 10, 10) }),
      node(5, { parentId: 3, rect: rect(290, 170, 20, 10) }),
    ];
    const result = analyzeLayout(snapshot(...nodes));
    expect(result.clipped).toEqual([{ node: 2, clippedBy: 1, visibleRect: rect(250, 150, 50, 50) }]);
    expect(clippedDescendantCounts(snapshot(...nodes))).toEqual(new Map([[2, 2]]));
  });

  it("collapses an off-screen subtree into one entry", () => {
    const nodes = [
      node(1, { rect: rect(950, 100, 100, 50) }),
      node(2, { parentId: 1, rect: rect(960, 100, 50, 10) }),
      node(3, { parentId: 1, rect: rect(990, 120, 40, 10) }),
    ];
    const result = analyzeLayout(snapshot(...nodes));
    expect(result.clipped).toEqual([{ node: 1, clippedBy: null, visibleRect: rect(950, 100, 50, 50) }]);
    expect(clippedDescendantCounts(snapshot(...nodes))).toEqual(new Map([[1, 2]]));
  });

  it("keeps a descendant clipped by a different clipper", () => {
    const result = analyzeLayout(
      snapshot(
        node(1, { rect: rect(950, 100, 100, 50) }),
        node(2, { parentId: 1, clipsChildren: true, rect: rect(950, 100, 20, 20) }),
        node(3, { parentId: 2, rect: rect(960, 100, 50, 10) }),
      ),
    );
    expect(result.clipped).toEqual([
      { node: 1, clippedBy: null, visibleRect: rect(950, 100, 50, 50) },
      { node: 3, clippedBy: 2, visibleRect: rect(960, 100, 10, 10) },
    ]);
  });

  it("clips a child outside a clipping parent to the remaining rect", () => {
    const result = analyzeLayout(
      snapshot(
        node(1, { clipsChildren: true, rect: rect(100, 100, 200, 200) }),
        node(2, { parentId: 1, rect: rect(250, 150, 100, 50) }),
      ),
    );
    expect(result.clipped).toEqual([{ node: 2, clippedBy: 1, visibleRect: rect(250, 150, 50, 50) }]);
  });

  it("uses a null visibleRect when nothing remains", () => {
    const result = analyzeLayout(
      snapshot(
        node(1, { clipsChildren: true, rect: rect(100, 100, 200, 200) }),
        node(2, { parentId: 1, rect: rect(400, 150, 100, 50) }),
      ),
    );
    expect(result.clipped).toEqual([{ node: 2, clippedBy: 1, visibleRect: null }]);
  });

  it("finds the nearest clipping ancestor through intermediate frames", () => {
    const result = analyzeLayout(
      snapshot(
        node(1, { clipsChildren: true, rect: rect(0, 0, 100, 100) }),
        node(2, { parentId: 1, rect: rect(0, 0, 100, 100) }),
        node(3, { parentId: 2, rect: rect(90, 0, 20, 20) }),
      ),
    );
    expect(result.clipped).toEqual([{ node: 3, clippedBy: 1, visibleRect: rect(90, 0, 10, 20) }]);
  });

  it("clips a node past the screen edge with clippedBy null", () => {
    const result = analyzeLayout(snapshot(node(1, { rect: rect(950, 100, 100, 50) })));
    expect(result.clipped).toEqual([{ node: 1, clippedBy: null, visibleRect: rect(950, 100, 50, 50) }]);
  });

  it("does not clip nodes that fit", () => {
    const result = analyzeLayout(
      snapshot(
        node(1, { clipsChildren: true, rect: rect(0, 0, 100, 100) }),
        node(2, { parentId: 1, rect: rect(10, 10, 80, 80) }),
      ),
    );
    expect(result.clipped).toEqual([]);
  });

  it("ignores hidden nodes", () => {
    const result = analyzeLayout(snapshot(node(1, { visible: false, shown: false, rect: rect(950, 100, 100, 50) })));
    expect(result.clipped).toEqual([]);
  });
});

describe("analyzeLayout unresolved", () => {
  it("lists only the roots of unresolved subtrees", () => {
    const result = analyzeLayout(
      snapshot(
        node(1),
        node(2, { parentId: 1 }),
        node(3, { parentId: 2 }),
        node(4, { rect: rect(0, 0, 10, 10) }),
        node(5, { parentId: 4 }),
        node(6, { parentId: 5 }),
      ),
    );
    expect(result.unresolved).toEqual([1, 5]);
  });

  it("lists visible nodes with a null rect", () => {
    const result = analyzeLayout(
      snapshot(node(1), node(2, { visible: false, shown: false }), node(3, { rect: rect(0, 0, 10, 10) })),
    );
    expect(result.unresolved).toEqual([1]);
  });
});
