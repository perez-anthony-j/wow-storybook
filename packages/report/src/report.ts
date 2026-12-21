import type { ClientCode, FrameSnapshot, LayoutReport, LuaErrorRecord, NotModelled } from "@wow-storybook/contracts";
import { analyzeLayout } from "./analysis.ts";

export interface BuildReportInput {
  addon: string;
  story: string;
  clientBuild: string | null;
  snapshot: FrameSnapshot;
  errors: LuaErrorRecord[];
  notModelled: NotModelled[];
  client?: ClientCode;
}

/** Combines a snapshot, its layout analysis and the Lua errors into a report. */
export function buildReport(input: BuildReportInput): LayoutReport {
  return { schemaVersion: 1, ...input, ...analyzeLayout(input.snapshot) };
}
