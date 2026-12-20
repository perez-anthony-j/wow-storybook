import type { FrameNode, LayoutReport, LuaErrorRecord, Rect } from "@wow-storybook/contracts";

const round = (value: number): number => Math.round(value * 100) / 100;

const formatRect = (rect: Rect): string =>
  `${round(rect.left)},${round(rect.bottom)} ${round(rect.width)}x${round(rect.height)}`;

function label(node: FrameNode): string {
  if (node.name !== null) return node.name;
  if (node.text !== null && node.text !== "") return `${node.objectType} "${node.text}"`;
  return `${node.objectType}#${node.id}`;
}

function formatError(error: LuaErrorRecord): string {
  const location = error.file === null ? "" : ` at ${error.file}${error.line === null ? "" : `:${error.line}`}`;
  const call = error.call === null ? "" : ` call=${error.call}`;
  return `- ${error.message}${location}${call} phase=${error.phase}`;
}

/** Renders a report as compact plain text: errors, overlaps, clipping, then the frame tree. */
export function formatReport(report: LayoutReport): string {
  const nodes = new Map(report.snapshot.nodes.map((node) => [node.id, node]));
  const children = new Map<number | null, FrameNode[]>();
  for (const node of report.snapshot.nodes) {
    const siblings = children.get(node.parentId) ?? [];
    siblings.push(node);
    children.set(node.parentId, siblings);
  }
  const unresolved = new Set(report.unresolved);

  const describe = (id: number): string => {
    const names: string[] = [];
    for (let current = nodes.get(id); current !== undefined; current = nodes.get(current.parentId ?? -1)) {
      names.push(label(current));
    }
    return `${names[0]} (${names.reverse().join(" > ")})`;
  };

  const countSubtree = (node: FrameNode): number =>
    1 + (children.get(node.id) ?? []).reduce((sum, child) => sum + countSubtree(child), 0);

  const lines: string[] = [`Layout report: ${report.addon} / ${report.story}`];
  if (report.clientBuild !== null) lines.push(`Client build: ${report.clientBuild}`);

  lines.push("", `Errors (${report.errors.length}):`);
  lines.push(...report.errors.map(formatError));

  lines.push("", `Overlaps (${report.overlaps.length}):`);
  for (const overlap of report.overlaps) {
    lines.push(`- ${describe(overlap.a)} overlaps ${describe(overlap.b)} at ${formatRect(overlap.intersection)}`);
  }

  lines.push("", `Clipped (${report.clipped.length}):`);
  for (const entry of report.clipped) {
    const by = entry.clippedBy === null ? "the screen edge" : describe(entry.clippedBy);
    const remaining = entry.visibleRect === null ? "nothing visible" : `visible ${formatRect(entry.visibleRect)}`;
    lines.push(`- ${describe(entry.node)} clipped by ${by}, ${remaining}`);
  }

  lines.push("", `Frame tree (${report.snapshot.nodes.length} nodes, ${report.unresolved.length} unresolved):`);
  const walk = (node: FrameNode, depth: number): void => {
    const indent = "  ".repeat(depth);
    if (!node.visible) {
      lines.push(`${indent}${label(node)} ${node.objectType} [hidden, ${countSubtree(node)} nodes]`);
      return;
    }
    const rect = node.rect === null ? "no rect" : formatRect(node.rect);
    const marker = unresolved.has(node.id) ? " [unresolved]" : "";
    lines.push(`${indent}${label(node)} ${node.objectType} ${rect}${marker}`);
    for (const child of children.get(node.id) ?? []) walk(child, depth + 1);
  };
  for (const root of children.get(null) ?? []) walk(root, 0);

  return lines.join("\n");
}
