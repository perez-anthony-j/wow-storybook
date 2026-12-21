import {
  CLIENT_ADDONS_DIRECTORY,
  SHIPPED_FAKES_DIRECTORY,
  STORY_DIRECTORY,
  STORY_FILE_SUFFIX,
  type ClientCode,
  type FrameNode,
  type LayoutReport,
  type LuaErrorRecord,
  type NotModelled,
  type Rect,
} from "@wow-storybook/contracts";
import { clippedDescendantCounts } from "./analysis.ts";

const MAX_LABEL_TEXT = 40;
const MAX_NOT_MODELLED_PLACES = 5;
const MAX_CLIENT_ERRORS = 10;
const STACK_FRAME = /^\s*([^\s[=(].*?):(\d+):/gm;
const WOW_ESCAPE = /\|(?:c[0-9a-fA-F]{8}|r|n|\||H[^|]*\|h|h|T[^|]*\|t|A[^|]*\|a)/g;

const round = (value: number): number => Math.round(value * 100) / 100;

const formatRect = (rect: Rect): string =>
  `${round(rect.left)},${round(rect.bottom)} ${round(rect.width)}x${round(rect.height)}`;

const formatSize = (rect: Rect): string => `${round(rect.width)}x${round(rect.height)}`;

function plainText(text: string): string {
  const stripped = text
    .replace(WOW_ESCAPE, (escape) => (escape === "|n" ? " " : escape === "||" ? "|" : ""))
    .replace(/\s+/g, " ")
    .trim();
  return stripped.length > MAX_LABEL_TEXT ? `${stripped.slice(0, MAX_LABEL_TEXT - 1)}…` : stripped;
}

function label(node: FrameNode): string {
  if (node.name !== null) return node.name;
  const text = node.text === null ? "" : plainText(node.text);
  if (text !== "") return `${node.objectType} "${text}"`;
  return `${node.objectType}#${node.id}`;
}

function formatError(error: LuaErrorRecord): string {
  const location = error.file === null ? "" : ` at ${error.file}${error.line === null ? "" : `:${error.line}`}`;
  const call = error.call === null ? "" : ` call=${error.call}`;
  return `- ${error.message}${location}${call} phase=${error.phase}`;
}

function formatNotModelled(entries: readonly NotModelled[]): string[] {
  const groups = new Map<string, NotModelled[]>();
  for (const entry of entries) groups.set(entry.what, [...(groups.get(entry.what) ?? []), entry]);
  return [...groups].flatMap(([what, places]) => {
    if (places.length > MAX_NOT_MODELLED_PLACES) {
      const total = places.reduce((sum, place) => sum + place.count, 0);
      return [`- ${what} in ${places.length} places${total > places.length ? ` x${total}` : ""}`];
    }
    return places.map((place) => {
      const location = place.file === null ? "" : ` at ${place.file}${place.line === null ? "" : `:${place.line}`}`;
      return `- ${what}${location}${place.count > 1 ? ` x${place.count}` : ""}`;
    });
  });
}

const counted = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? "" : "s"}`;

const isAddonFile = (file: string): boolean => !file.startsWith(`${CLIENT_ADDONS_DIRECTORY}/`) && !file.startsWith(`${SHIPPED_FAKES_DIRECTORY}/`);

/** Where addon code led to a client error: the error's own location when it is in an addon file, else the innermost addon frame of its stack. */
function addonOrigin(error: LuaErrorRecord): string | null {
  if (error.file !== null && isAddonFile(error.file)) return `${error.file}${error.line === null ? "" : `:${error.line}`}`;
  for (const [, file = "", line] of (error.stack ?? "").matchAll(STACK_FRAME)) if (isAddonFile(file)) return `${file}:${line}`;
  return null;
}

function countedLines(lines: readonly string[]): [line: string, count: number][] {
  const counts = new Map<string, number>();
  for (const line of lines) counts.set(line, (counts.get(line) ?? 0) + 1);
  return [...counts];
}

const withCount = ([line, count]: [string, number]): string => (count > 1 ? `${line} x${count}` : line);

function formatClientCode(client: ClientCode): string[] {
  const heading = `Client code (${counted(client.addons.length, "addon")}, ${counted(client.errors.length, "error")}, ${client.notModelled.length} not modelled):`;
  const frequent = countedLines(client.errors.map(formatError)).sort(([, left], [, right]) => right - left);
  const listed = frequent.slice(0, MAX_CLIENT_ERRORS).map(withCount);
  const rest = frequent.length - listed.length;
  const reached = client.errors.flatMap((error) => {
    const origin = addonOrigin(error);
    return origin === null ? [] : [`${formatError(error)} from ${origin}`];
  });
  return [
    heading,
    ...listed,
    ...(rest > 0 ? [`- ${rest} more, in the JSON report`] : []),
    ...(reached.length > 0 ? [`Client errors the addon's code led to (${reached.length}):`, ...countedLines(reached).map(withCount)] : []),
  ];
}

function formatScope(report: LayoutReport): string[] {
  const { scope } = report;
  if (scope === undefined) return [];
  if (scope.kind === "full") return ["Scope: every node (--full)"];
  const { client, dependency } = scope.leftOut;
  const dependencies = dependency === 0 ? "" : `, ${counted(dependency, "hidden dependency node")}`;
  return [`Scope: the addon's frames; ${counted(client, "client node")} left out (hidden, or not shown by the addon)${dependencies}; --full lists every node`];
}

function noWindow(report: LayoutReport): string {
  const story = `${report.addon}/${STORY_DIRECTORY}/<name>${STORY_FILE_SUFFIX}`;
  return (
    `No window: ${report.addon} has no visible top-level frame after story ${report.story}, so no image was written. ` +
    `Write a story that opens its window (${story}, for example calling its slash command with Preview.RunSlashCommand) and pass --story <name>; --full writes the whole screen.`
  );
}

/**
 * Renders a report as compact plain text: what it covers, the images
 * written and the addon's frames attached to client frames, then errors,
 * overlaps, clipping, what is not modelled, the most frequent of the client code's own errors when
 * it was loaded and every one of them that addon code led to, with the
 * addon line it came from, then the frame tree.
 */
export function formatReport(report: LayoutReport): string {
  const nodes = new Map(report.snapshot.nodes.map((node) => [node.id, node]));
  const children = new Map<number | null, FrameNode[]>();
  for (const node of report.snapshot.nodes) {
    const siblings = children.get(node.parentId) ?? [];
    siblings.push(node);
    children.set(node.parentId, siblings);
  }
  const unresolved = new Set(report.unresolved);
  const clippedCounts = clippedDescendantCounts(report.snapshot);

  const describe = (id: number): string => {
    const names: string[] = [];
    for (let current = nodes.get(id); current !== undefined; current = nodes.get(current.parentId ?? -1)) {
      names.push(label(current));
    }
    return `${names[0]} (${names.reverse().join(" > ")})`;
  };

  const countSubtree = (node: FrameNode): number =>
    1 + (children.get(node.id) ?? []).reduce((sum, child) => sum + countSubtree(child), 0);

  const countUnresolvedBelow = (node: FrameNode): number =>
    (children.get(node.id) ?? []).reduce(
      (sum, child) => sum + (child.visible && child.rect === null ? 1 : 0) + countUnresolvedBelow(child),
      0,
    );

  const plural = (count: number): string => `${count} ${count === 1 ? "descendant" : "descendants"}`;

  const lines: string[] = [`Layout report: ${report.addon} / ${report.story}`];
  if (report.clientBuild !== null) lines.push(`Client build: ${report.clientBuild}`);
  lines.push(...formatScope(report));
  const isAddonScope = report.scope?.kind === "addon";
  if (report.images !== undefined) {
    if (report.images.length === 0 && isAddonScope) lines.push(noWindow(report));
    else lines.push(`Images (${report.images.length}):`);
    for (const image of report.images) {
      const window = image.window === null ? undefined : nodes.get(image.window);
      const where = `${formatSize(image.rect)} at ${round(image.rect.left)},${round(image.rect.bottom)}`;
      lines.push(image.window === null ? `- ${image.path}: the whole screen ${formatSize(image.rect)}` : `- ${image.path}: ${window === undefined ? `#${image.window}` : label(window)} ${where}`);
    }
  }
  const attached = isAddonScope ? (report.attached ?? []) : [];
  if (attached.length > 0) {
    lines.push(`Attached to client frames, not in any image (${attached.length}):`);
    for (const id of attached) {
      const rect = nodes.get(id)?.rect ?? null;
      lines.push(`- ${describe(id)} ${rect === null ? "no rect" : formatRect(rect)}`);
    }
  }

  const textureFailures = report.textureFailures ?? [];
  if (textureFailures.length > 0) {
    lines.push(`Textures not loaded (${textureFailures.length}):`);
    lines.push(...textureFailures.map(({ texture, reason }) => `- ${texture}: ${reason}`));
  }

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
    const affected = clippedCounts.get(entry.node) ?? 0;
    const tail = affected === 0 ? "" : `, ${plural(affected)} clipped the same way`;
    lines.push(`- ${describe(entry.node)} clipped by ${by}, ${remaining}${tail}`);
  }

  lines.push("", `Not modelled (${report.notModelled.length}):`);
  lines.push(...formatNotModelled(report.notModelled));

  if (report.client !== undefined) lines.push("", ...formatClientCode(report.client));

  const context = new Set(report.scope?.context ?? []);
  const owned = (node: FrameNode): string => (!context.has(node.id) ? "" : node.owner?.kind === "dependency" ? " [dependency]" : " [client]");
  lines.push("", `Frame tree (${report.snapshot.nodes.length - context.size} nodes, ${report.unresolved.length} unresolved):`);
  const walk = (node: FrameNode, depth: number): void => {
    const indent = "  ".repeat(depth);
    if (!node.visible) {
      lines.push(`${indent}${label(node)} ${node.objectType} [hidden, ${countSubtree(node)} nodes]${owned(node)}`);
      return;
    }
    const rect = node.rect === null ? "no rect" : formatRect(node.rect);
    const below = unresolved.has(node.id) ? countUnresolvedBelow(node) : 0;
    const marker = !unresolved.has(node.id) ? "" : below === 0 ? " [unresolved]" : ` [unresolved, ${plural(below)} also without a rect]`;
    lines.push(`${indent}${label(node)} ${node.objectType} ${rect}${marker}${owned(node)}`);
    for (const child of children.get(node.id) ?? []) walk(child, depth + 1);
  };
  for (const root of children.get(null) ?? []) walk(root, 0);

  return lines.join("\n");
}
