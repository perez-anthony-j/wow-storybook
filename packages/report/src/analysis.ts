import type { Clipped, FrameNode, FrameSnapshot, Overlap, Rect } from "@wow-storybook/contracts";

const EPSILON = 0.01;

export interface LayoutAnalysis {
  overlaps: Overlap[];
  clipped: Clipped[];
  unresolved: number[];
}

interface Candidate {
  node: FrameNode;
  rect: Rect;
  ancestors: Set<number>;
}

interface Clipper {
  id: number;
  rect: Rect;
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

function glyphRect(node: FrameNode, rect: Rect): Rect {
  if (node.objectType !== "FontString" || node.stringWidth === null || node.stringHeight === null) return rect;
  const width = Math.min(node.stringWidth, rect.width);
  const height = Math.min(node.stringHeight, rect.height);
  const slackX = rect.width - width;
  const slackY = rect.height - height;
  const justifyH = node.justifyH ?? "CENTER";
  const justifyV = node.justifyV ?? "MIDDLE";
  const left = rect.left + (justifyH === "LEFT" ? 0 : justifyH === "RIGHT" ? slackX : slackX / 2);
  const bottom = rect.bottom + (justifyV === "BOTTOM" ? 0 : justifyV === "TOP" ? slackY : slackY / 2);
  return { left, bottom, width, height };
}

function findClipped(snapshot: FrameSnapshot): { clipped: Clipped[]; affected: Map<number, number> } {
  const byId = new Map(snapshot.nodes.map((node) => [node.id, node]));
  const screen: Rect = { left: 0, bottom: 0, width: snapshot.screen.width, height: snapshot.screen.height };
  const entries = new Map<number, Clipped>();
  const topOf = new Map<number, number>();
  const affected = new Map<number, number>();
  const clipped: Clipped[] = [];

  for (const node of snapshot.nodes) {
    if (!node.visible || node.rect === null) continue;
    let clipper: Clipper | null = null;
    for (let a = byId.get(node.parentId ?? -1); a !== undefined && clipper === null; a = byId.get(a.parentId ?? -1)) {
      if (a.clipsChildren && a.rect !== null) clipper = { id: a.id, rect: a.rect };
    }
    const bounds = clipper === null ? screen : clipper.rect;
    if (isInside(node.rect, bounds)) continue;
    const entry: Clipped = { node: node.id, clippedBy: clipper === null ? null : clipper.id, visibleRect: intersect(node.rect, bounds) };
    entries.set(node.id, entry);

    let sameReason: number | null = null;
    for (let a = byId.get(node.parentId ?? -1); a !== undefined && sameReason === null; a = byId.get(a.parentId ?? -1)) {
      if (entries.get(a.id)?.clippedBy === entry.clippedBy) sameReason = a.id;
    }
    if (sameReason === null) {
      clipped.push(entry);
      continue;
    }
    const root = topOf.get(sameReason) ?? sameReason;
    topOf.set(node.id, root);
    affected.set(root, (affected.get(root) ?? 0) + 1);
  }
  return { clipped, affected };
}

/** Counts, for each reported clipped node, the descendants clipped the same way and left out of the report. */
export function clippedDescendantCounts(snapshot: FrameSnapshot): Map<number, number> {
  return findClipped(snapshot).affected;
}

/**
 * Finds overlapping labels and controls, the topmost clipped node of each
 * clipped subtree, and visible nodes whose anchors do not resolve while their
 * parent does. Text is compared by its glyph box, and pairs whose owning
 * frames sit in different strata are skipped.
 */
export function analyzeLayout(snapshot: FrameSnapshot): LayoutAnalysis {
  const byId = new Map(snapshot.nodes.map((node) => [node.id, node]));

  const ancestorIds = (node: FrameNode): Set<number> => {
    const ids = new Set<number>();
    for (let id = node.parentId; id !== null; id = byId.get(id)?.parentId ?? null) ids.add(id);
    return ids;
  };

  const owningStrata = (node: FrameNode): FrameNode["strata"] =>
    node.strata ?? byId.get(node.parentId ?? -1)?.strata ?? null;

  const unresolved = snapshot.nodes
    .filter((node) => node.visible && node.rect === null)
    .filter((node) => node.parentId === null || byId.get(node.parentId)?.rect !== null)
    .map((node) => node.id);

  const candidates: Candidate[] = [];
  for (const node of snapshot.nodes) {
    if (!node.visible || node.rect === null || !isCandidate(node)) continue;
    candidates.push({ node, rect: glyphRect(node, node.rect), ancestors: ancestorIds(node) });
  }

  const overlaps: Overlap[] = [];
  for (const [i, first] of candidates.entries()) {
    for (const second of candidates.slice(i + 1)) {
      if (first.ancestors.has(second.node.id) || second.ancestors.has(first.node.id)) continue;
      const strataA = owningStrata(first.node);
      const strataB = owningStrata(second.node);
      if (strataA !== null && strataB !== null && strataA !== strataB) continue;
      const intersection = intersect(first.rect, second.rect);
      if (intersection === null || intersection.width * intersection.height <= EPSILON) continue;
      const [a, b] = first.node.id < second.node.id ? [first.node.id, second.node.id] : [second.node.id, first.node.id];
      overlaps.push({ a, b, intersection });
    }
  }
  overlaps.sort((x, y) => x.a - y.a || x.b - y.b);

  return { overlaps, clipped: findClipped(snapshot).clipped, unresolved };
}
