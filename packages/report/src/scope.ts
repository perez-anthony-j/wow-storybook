import type { FrameNode, FrameSnapshot, NodeOwner, PreviewWindow, Rect, ReportScope } from "@wow-storybook/contracts";

/** Margin around a window's image, in UI units. */
const WINDOW_MARGIN = 8;

const ROOT_PARENT = "UIParent";

/** Whether the previewed addon or its story created a node; a node with no recorded owner counts as the addon's. */
function isAddonOwned(owner: NodeOwner | undefined): boolean {
  return owner === undefined || owner.kind === "addon" || owner.kind === "story";
}

function shownByAddonCode(node: FrameNode): boolean {
  return node.shownBy !== undefined && (isAddonOwned(node.shownBy) || node.shownBy.kind === "dependency");
}

const isFrame = (node: FrameNode): boolean => node.strata !== null;

function ancestorsOf(node: FrameNode, byId: ReadonlyMap<number, FrameNode>): FrameNode[] {
  const ancestors: FrameNode[] = [];
  for (let current = byId.get(node.parentId ?? -1); current !== undefined; current = byId.get(current.parentId ?? -1)) ancestors.push(current);
  return ancestors;
}

/**
 * The nodes a report in addon scope lists (see {@link ReportScope}): what
 * the addon or its story created, its dependencies' visible nodes, and
 * visible client nodes that such code or a dependency showed, or that sit
 * inside such a node.
 */
export function addonScope(snapshot: FrameSnapshot): { snapshot: FrameSnapshot; scope: ReportScope } {
  const byId = new Map(snapshot.nodes.map((node) => [node.id, node]));
  const listed = new Set<number>();
  const pulledIn = new Set<number>();
  for (const node of snapshot.nodes) {
    const parent = byId.get(node.parentId ?? -1);
    const inside = parent !== undefined && pulledIn.has(parent.id);
    const addon = isAddonOwned(node.owner) || (node.visible && (shownByAddonCode(node) || inside));
    if (addon) pulledIn.add(node.id);
    if (addon || (node.visible && node.owner?.kind === "dependency")) listed.add(node.id);
  }
  const context = new Set<number>();
  for (const node of snapshot.nodes) {
    if (listed.has(node.id)) for (const ancestor of ancestorsOf(node, byId)) if (!listed.has(ancestor.id)) context.add(ancestor.id);
  }
  const leftOut = { client: 0, dependency: 0 };
  for (const node of snapshot.nodes) {
    if (listed.has(node.id) || context.has(node.id)) continue;
    if (node.owner?.kind === "dependency") leftOut.dependency += 1;
    else leftOut.client += 1;
  }
  return {
    snapshot: { ...snapshot, nodes: snapshot.nodes.filter((node) => listed.has(node.id) || context.has(node.id)) },
    scope: { kind: "addon", context: [...context], leftOut },
  };
}

function intersect(a: Rect, b: Rect): Rect | null {
  const left = Math.max(a.left, b.left);
  const bottom = Math.max(a.bottom, b.bottom);
  const right = Math.min(a.left + a.width, b.left + b.width);
  const top = Math.min(a.bottom + a.height, b.bottom + b.height);
  return right <= left || top <= bottom ? null : { left, bottom, width: right - left, height: top - bottom };
}

function union(a: Rect | null, b: Rect | null): Rect | null {
  if (a === null || b === null) return a ?? b;
  const left = Math.min(a.left, b.left);
  const bottom = Math.min(a.bottom, b.bottom);
  return { left, bottom, width: Math.max(a.left + a.width, b.left + b.width) - left, height: Math.max(a.bottom + a.height, b.bottom + b.height) - bottom };
}

/**
 * The addon's top-level windows, largest first (see `windows` in the layout
 * report), and its visible frames attached to client frames. A window
 * whose visible nodes have no rectangle on screen is left out.
 */
export function findWindows(snapshot: FrameSnapshot): { windows: PreviewWindow[]; attached: number[] } {
  const byId = new Map(snapshot.nodes.map((node) => [node.id, node]));
  const children = new Map<number, FrameNode[]>();
  for (const node of snapshot.nodes) {
    if (node.parentId === null) continue;
    const siblings = children.get(node.parentId) ?? [];
    siblings.push(node);
    children.set(node.parentId, siblings);
  }
  const screen: Rect = { left: 0, bottom: 0, width: snapshot.screen.width, height: snapshot.screen.height };
  const addonCode = (node: FrameNode): boolean => isAddonOwned(node.owner) || shownByAddonCode(node);

  const covered = (node: FrameNode, bounds: Rect): Rect | null => {
    if (!node.visible) return null;
    const own = node.rect === null ? null : intersect(node.rect, bounds);
    const inner = node.clipsChildren && node.rect !== null ? intersect(node.rect, bounds) : bounds;
    if (inner === null) return own;
    return (children.get(node.id) ?? []).reduce((total, child) => union(total, covered(child, inner)), own);
  };

  const area = (root: FrameNode): Rect | null => {
    const found = covered(root, screen);
    if (found === null) return null;
    const { left, bottom, width, height } = found;
    return intersect({ left: left - WINDOW_MARGIN, bottom: bottom - WINDOW_MARGIN, width: width + 2 * WINDOW_MARGIN, height: height + 2 * WINDOW_MARGIN }, screen);
  };

  const windows: PreviewWindow[] = [];
  const attached: number[] = [];
  for (const node of snapshot.nodes) {
    if (!isFrame(node) || !node.visible || !addonCode(node)) continue;
    const parent = byId.get(node.parentId ?? -1);
    if (parent !== undefined && addonCode(parent)) continue;
    if (parent === undefined || (parent.name === ROOT_PARENT && parent.parentId === null)) {
      const rect = area(node);
      if (rect !== null) windows.push({ id: node.id, rect });
    } else if (isAddonOwned(node.owner) && !ancestorsOf(node, byId).some(addonCode)) {
      attached.push(node.id);
    }
  }
  windows.sort((a, b) => b.rect.width * b.rect.height - a.rect.width * a.rect.height);
  return { windows, attached };
}
