import type { DrawLayer, FrameNode, FrameStrata, Rect } from "@wow-storybook/contracts";

const STRATA: readonly FrameStrata[] = [
  "WORLD",
  "BACKGROUND",
  "LOW",
  "MEDIUM",
  "HIGH",
  "DIALOG",
  "FULLSCREEN",
  "FULLSCREEN_DIALOG",
  "TOOLTIP",
];

const LAYERS: readonly DrawLayer[] = ["BACKGROUND", "BORDER", "ARTWORK", "OVERLAY", "HIGHLIGHT"];

export interface CssBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Converts a bottom-left-origin rectangle to a top-left-origin box inside a screen of the given height. */
export function toCssBox(rect: Rect, screenHeight: number): CssBox {
  return { left: rect.left, top: screenHeight - rect.bottom - rect.height, width: rect.width, height: rect.height };
}

/**
 * Orders nodes the way the client draws them: frame strata, then frame level,
 * then creation order of the owning frame. Inside a frame, the frame comes
 * first, then its regions by draw layer, sub level and creation order.
 */
export function paintOrder(nodes: readonly FrameNode[]): FrameNode[] {
  const index = new Map(nodes.map((node, position) => [node.id, position]));
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const keyed = nodes.map((node, position) => {
    const isRegion = node.drawLayer !== null;
    const owner = isRegion && node.parentId !== null ? (byId.get(node.parentId) ?? node) : node;
    return {
      node,
      key: [
        STRATA.indexOf(owner.strata ?? "MEDIUM"),
        owner.level ?? 0,
        index.get(owner.id) ?? position,
        isRegion ? 1 : 0,
        node.drawLayer === null ? 0 : LAYERS.indexOf(node.drawLayer),
        node.subLevel ?? 0,
        position,
      ],
    };
  });
  keyed.sort((a, b) => {
    for (let i = 0; i < a.key.length; i++) {
      const difference = (a.key[i] ?? 0) - (b.key[i] ?? 0);
      if (difference !== 0) return difference;
    }
    return 0;
  });
  return keyed.map((entry) => entry.node);
}
