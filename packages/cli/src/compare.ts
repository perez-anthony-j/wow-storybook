import { DEFAULT_LAYOUT_TOLERANCE } from "@wow-storybook/contracts";
import type { FrameSnapshot, LayoutDifference, Recording, Rect } from "@wow-storybook/contracts";
import { snapshotPaths } from "./paths.ts";

export class ClientBuildMismatchError extends Error {
  constructor(expected: string, actual: string) {
    super(`recording was made on client build ${actual}, expected ${expected}`);
    this.name = "ClientBuildMismatchError";
  }
}

export interface CompareOptions {
  tolerance?: number;
  clientBuild?: string;
}

type Delta = NonNullable<LayoutDifference["delta"]>;

const GENERATED_SEGMENTS = /(?:\.[cr]\d+)+$/;

function rectDelta(recorded: Rect, preview: Rect): Delta {
  return {
    left: preview.left - recorded.left,
    bottom: preview.bottom - recorded.bottom,
    width: preview.width - recorded.width,
    height: preview.height - recorded.height,
  };
}

export function compareLayout(
  recording: Recording,
  snapshot: FrameSnapshot,
  options: CompareOptions = {},
): LayoutDifference[] {
  const tolerance = options.tolerance ?? DEFAULT_LAYOUT_TOLERANCE;
  if (options.clientBuild !== undefined && options.clientBuild !== recording.clientBuild) {
    throw new ClientBuildMismatchError(options.clientBuild, recording.clientBuild);
  }

  const previewByPath = new Map<string, Rect | null>();
  const paths = snapshotPaths(snapshot);
  for (const node of snapshot.nodes) {
    const path = paths.get(node.id);
    if (path !== undefined) previewByPath.set(path, node.rect);
  }

  const recordedPaths = new Set(recording.frames.map((frame) => frame.path));
  const differences: LayoutDifference[] = [];

  for (const frame of recording.frames) {
    if (frame.rect === null) {
      differences.push({
        path: frame.path,
        kind: "unknown-in-game",
        recorded: null,
        preview: previewByPath.get(frame.path) ?? null,
        delta: null,
      });
      continue;
    }
    const preview = previewByPath.get(frame.path) ?? null;
    if (preview === null) {
      differences.push({ path: frame.path, kind: "missing-in-preview", recorded: frame.rect, preview: null, delta: null });
      continue;
    }
    const delta = rectDelta(frame.rect, preview);
    const resized = Math.abs(delta.width) > tolerance || Math.abs(delta.height) > tolerance;
    const moved = Math.abs(delta.left) > tolerance || Math.abs(delta.bottom) > tolerance;
    if (resized || moved) {
      differences.push({ path: frame.path, kind: resized ? "resized" : "moved", recorded: frame.rect, preview, delta });
    }
  }

  for (const [path, preview] of previewByPath) {
    if (recordedPaths.has(path)) continue;
    if (!recordedPaths.has(path.replace(GENERATED_SEGMENTS, ""))) continue;
    differences.push({ path, kind: "missing-in-game", recorded: null, preview, delta: null });
  }

  return differences;
}

const round = (value: number): number => Math.round(value * 100) / 100 || 0;

export function formatDifferences(differences: LayoutDifference[]): string {
  const lines = differences.map((difference) => {
    const { delta } = difference;
    const fields =
      delta === null
        ? ""
        : ` left=${round(delta.left)} bottom=${round(delta.bottom)} width=${round(delta.width)} height=${round(delta.height)}`;
    return `${difference.path} ${difference.kind}${fields}`;
  });
  const counts = new Map<string, number>();
  for (const { kind } of differences) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  const breakdown = [...counts].map(([kind, count]) => `${count} ${kind}`).join(", ");
  lines.push(differences.length === 0 ? "0 differences" : `${differences.length} differences: ${breakdown}`);
  return lines.join("\n");
}
