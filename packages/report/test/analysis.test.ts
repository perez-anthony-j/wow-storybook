import { describe, expect, it } from "vitest";
import { analyzeLayout } from "../src/index.ts";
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

describe("analyzeLayout clipping", () => {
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
  it("lists visible nodes with a null rect", () => {
    const result = analyzeLayout(
      snapshot(node(1), node(2, { visible: false, shown: false }), node(3, { rect: rect(0, 0, 10, 10) })),
    );
    expect(result.unresolved).toEqual([1]);
  });
});
