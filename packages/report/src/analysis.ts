import type { Clipped, FrameNode, FrameSnapshot, Overlap, Rect } from "@wow-storybook/contracts";

const EPSILON = 0.01;

export interface LayoutAnalysis {
  overlaps: Overlap[];
  clipped: Clipped[];
  unresolved: number[];
}

function intersect(a: Rect, b: Rect): Rect | null {
  const left = Math.max(a.left, b.left);
  const bottom = Math.max(a.bottom, b.bottom);
  const right = Math.min(a.left + a.width, b.left + b.width);
  const top = Math.min(a.bottom + a.height, b.bottom + b.height);
  if (right - left <= 0 || top - bottom <= 0) return null;
  return { left, bottom, width: right - left, height: top - bottom };
}

function isInside(inner: Rect, outer: Rect): boolean {
  return (
    inner.left >= outer.left - EPSILON &&
    inner.bottom >= outer.bottom - EPSILON &&
    inner.left + inner.width <= outer.left + outer.width + EPSILON &&
    inner.bottom + inner.height <= outer.bottom + outer.height + EPSILON
  );
}

function isCandidate(node: FrameNode): boolean {
  if (node.objectType === "FontString") return node.text !== null && node.text !== "";
  return node.mouseEnabled;
}

/**
 * Finds overlapping labels and controls, nodes clipped by an ancestor or the
 * screen, and visible nodes whose anchors do not resolve.
 */
export function analyzeLayout(snapshot: FrameSnapshot): LayoutAnalysis {
  const byId = new Map(snapshot.nodes.map((node) => [node.id, node]));

  const ancestorIds = (node: FrameNode): Set<number> => {
    const ids = new Set<number>();
    for (let id = node.parentId; id !== null; id = byId.get(id)?.parentId ?? null) ids.add(id);
    return ids;
  };

  const unresolved = snapshot.nodes.filter((node) => node.visible && node.rect === null).map((node) => node.id);

  const candidates = snapshot.nodes.filter((node) => node.visible && node.rect !== null && isCandidate(node));
  const ancestors = new Map(candidates.map((node) => [node.id, ancestorIds(node)]));
  const overlaps: Overlap[] = [];
  for (let i = 0; i < candidates.length; i++) {
    for (let j = i + 1; j < candidates.length; j++) {
      const first = candidates[i]!;
      const second = candidates[j]!;
      if (ancestors.get(first.id)!.has(second.id) || ancestors.get(second.id)!.has(first.id)) continue;
      const intersection = intersect(first.rect!, second.rect!);
      if (intersection === null || intersection.width * intersection.height <= EPSILON) continue;
      const [a, b] = first.id < second.id ? [first.id, second.id] : [second.id, first.id];
      overlaps.push({ a, b, intersection });
    }
  }
  overlaps.sort((x, y) => x.a - y.a || x.b - y.b);

  const screen: Rect = { left: 0, bottom: 0, width: snapshot.screen.width, height: snapshot.screen.height };
  const clipped: Clipped[] = [];
  for (const node of snapshot.nodes) {
    if (!node.visible || node.rect === null) continue;
    let clipper: FrameNode | undefined;
    for (let id = node.parentId; id !== null && clipper === undefined; ) {
      const ancestor = byId.get(id)!;
      if (ancestor.clipsChildren && ancestor.rect !== null) clipper = ancestor;
      id = ancestor.parentId;
    }
    if (clipper !== undefined) {
      if (!isInside(node.rect, clipper.rect!)) {
        clipped.push({ node: node.id, clippedBy: clipper.id, visibleRect: intersect(node.rect, clipper.rect!) });
      }
    } else if (!isInside(node.rect, screen)) {
      clipped.push({ node: node.id, clippedBy: null, visibleRect: intersect(node.rect, screen) });
    }
  }

  return { overlaps, clipped, unresolved };
}
