import { DEFAULT_LAYOUT_TOLERANCE } from "@wow-storybook/contracts";
import type { FrameSnapshot, LayoutDifference, Recording, Rect } from "@wow-storybook/contracts";
import { snapshotPaths } from "./paths.ts";

export class ClientBuildMismatchError extends Error {
  constructor(expected: string, actual: string) {
    super(`recording was made on client build ${actual}, expected ${expected}`);
    this.name = "ClientBuildMismatchError";
  }
}

export class ScreenMismatchError extends Error {
  constructor(recorded: Recording["screen"], preview: FrameSnapshot["screen"]) {
    super(
      `recording was made at ${recorded.width}x${recorded.height} UI units, the preview ran at ${preview.width}x${preview.height}`,
    );
    this.name = "ScreenMismatchError";
  }
}

export interface LayoutComparison {
  differences: LayoutDifference[];
  unresolvedInPreview: string[];
}

export interface CompareOptions {
  tolerance?: number;
  clientBuild?: string;
}

type Delta = NonNullable<LayoutDifference["delta"]>;

const SCREEN_TOLERANCE = 0.01;

const GENERATED_SEGMENTS = /(?:\.[cr]\d+)+$/;

function rectDelta(recorded: Rect, preview: Rect): Delta {
  return {
    left: preview.left - recorded.left,
    bottom: preview.bottom - recorded.bottom,
    width: preview.width - recorded.width,
    height: preview.height - recorded.height,
  };
}

/** The screen size the preview must run at for its layout to be comparable with `recording`. */
export function screenForRecording(recording: Recording): Recording["screen"] {
  return { width: recording.screen.width, height: recording.screen.height };
}

export function compareLayout(
  recording: Recording,
  snapshot: FrameSnapshot,
  options: CompareOptions = {},
): LayoutComparison {
  const tolerance = options.tolerance ?? DEFAULT_LAYOUT_TOLERANCE;
  if (options.clientBuild !== undefined && options.clientBuild !== recording.clientBuild) {
    throw new ClientBuildMismatchError(options.clientBuild, recording.clientBuild);
  }
  if (
    Math.abs(recording.screen.width - snapshot.screen.width) > SCREEN_TOLERANCE ||
    Math.abs(recording.screen.height - snapshot.screen.height) > SCREEN_TOLERANCE
  ) {
    throw new ScreenMismatchError(recording.screen, snapshot.screen);
  }

  const previewByPath = new Map<string, Rect | null>();
  const paths = snapshotPaths(snapshot);
  for (const node of snapshot.nodes) {
    const path = paths.get(node.id);
    if (path !== undefined) previewByPath.set(path, node.rect);
  }

  const recordedPaths = new Set(recording.frames.map((frame) => frame.path));
  const differences: LayoutDifference[] = [];
  const unresolvedInPreview: string[] = [];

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
      if (previewByPath.has(frame.path)) unresolvedInPreview.push(frame.path);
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

  return { differences, unresolvedInPreview };
}

const round = (value: number): number => Math.round(value * 100) / 100 || 0;

export function formatDifferences({ differences, unresolvedInPreview }: LayoutComparison): string {
  const unresolved = new Set(unresolvedInPreview);
  const describeKind = (difference: LayoutDifference): string =>
    difference.preview === null && unresolved.has(difference.path) ? "unresolved in preview" : difference.kind;
  const lines = differences.map((difference) => {
    const { delta } = difference;
    const fields =
      delta === null
        ? ""
        : ` left=${round(delta.left)} bottom=${round(delta.bottom)} width=${round(delta.width)} height=${round(delta.height)}`;
    return `${difference.path} ${describeKind(difference)}${fields}`;
  });
  const counts = new Map<string, number>();
  for (const difference of differences) {
    const kind = describeKind(difference);
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  const breakdown = [...counts].map(([kind, count]) => `${count} ${kind}`).join(", ");
  lines.push(differences.length === 0 ? "0 differences" : `${differences.length} differences: ${breakdown}`);
  return lines.join("\n");
}
