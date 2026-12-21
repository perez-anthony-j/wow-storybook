import type { LuaRuntime } from "@wow-storybook/contracts";
import { startPreviewPage } from "@wow-storybook/renderer";
import type { RunPreview } from "@wow-storybook/renderer";
import { LUA_ERROR, fixtureResult } from "./snapshot.ts";

const runPreview: RunPreview = async ({ addon, story }) => {
  if (addon !== "Fixture") throw new Error(`unexpected addon ${addon}`);
  return fixtureResult(story, story === "broken" ? [LUA_ERROR] : []);
};

const container = document.getElementById("preview-root");
if (container === null) throw new Error("missing #preview-root");
await startPreviewPage({ runPreview, createLua: () => Promise.resolve({} as LuaRuntime) }, container);
