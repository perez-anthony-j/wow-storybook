import type { ClientCode, FrameSnapshot, LayoutReport, LuaErrorRecord, NotModelled } from "@wow-storybook/contracts";
import { analyzeLayout } from "./analysis.ts";
import { addonScope, findWindows } from "./scope.ts";

export interface BuildReportInput {
  addon: string;
  story: string;
  clientBuild: string | null;
  snapshot: FrameSnapshot;
  errors: LuaErrorRecord[];
  notModelled: NotModelled[];
  client?: ClientCode;
  /** "addon" keeps the nodes of {@link addonScope}; "full" keeps every node. */
  scope: "addon" | "full";
}

/**
 * Combines a snapshot, its layout analysis and the Lua errors into a report.
 * In addon scope the analysis runs on the nodes in scope and their context;
 * an overlap is kept when both its nodes are in scope, and a clipped or
 * unresolved node when it is.
 */
export function buildReport({ scope, ...input }: BuildReportInput): LayoutReport {
  const { windows, attached } = findWindows(input.snapshot);
  if (scope === "full") {
    return { schemaVersion: 1, ...input, ...analyzeLayout(input.snapshot), scope: { kind: "full", context: [], leftOut: { client: 0, dependency: 0 } }, windows, attached };
  }
  const scoped = addonScope(input.snapshot);
  const analysis = analyzeLayout(scoped.snapshot);
  const context = new Set(scoped.scope.context);
  const listed = new Set(scoped.snapshot.nodes.flatMap((node) => (context.has(node.id) ? [] : [node.id])));
  return {
    schemaVersion: 1,
    ...input,
    snapshot: scoped.snapshot,
    overlaps: analysis.overlaps.filter((overlap) => listed.has(overlap.a) && listed.has(overlap.b)),
    clipped: analysis.clipped.filter((entry) => listed.has(entry.node)),
    unresolved: analysis.unresolved.filter((id) => listed.has(id)),
    scope: scoped.scope,
    windows,
    attached,
  };
}
