import type { FrameSnapshot } from "@wow-storybook/contracts";

const REGION_TYPES = new Set(["Texture", "FontString", "Line", "MaskTexture"]);

/**
 * Maps node ids to recorder-style paths. Nodes with no named ancestor have no
 * entry. When several nodes share a global name only the last one is named by
 * it, as the game resolves a name to the most recently created object.
 */
export function snapshotPaths(snapshot: FrameSnapshot): Map<number, string> {
  const paths = new Map<number, string>();
  const frameCounts = new Map<number, number>();
  const regionCounts = new Map<number, number>();
  const lastIdByName = new Map<string, number>();
  for (const node of snapshot.nodes) {
    if (node.name !== null) lastIdByName.set(node.name, node.id);
  }

  for (const node of snapshot.nodes) {
    const isRegion = REGION_TYPES.has(node.objectType);
    let suffix: string | null = null;
    if (node.parentId !== null) {
      const counts = isRegion ? regionCounts : frameCounts;
      const position = (counts.get(node.parentId) ?? 0) + 1;
      counts.set(node.parentId, position);
      suffix = `${isRegion ? "r" : "c"}${position}`;
    }

    if (node.name !== null && lastIdByName.get(node.name) === node.id) {
      paths.set(node.id, node.name);
      continue;
    }
    const parentPath = node.parentId === null ? undefined : paths.get(node.parentId);
    if (parentPath !== undefined && suffix !== null) paths.set(node.id, `${parentPath}.${suffix}`);
  }
  return paths;
}
