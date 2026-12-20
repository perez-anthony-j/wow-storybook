import type { AddonFiles, LuaRuntime, PreviewResult } from "@wow-storybook/contracts";
import { createDomTextMeasurer, defaultFontFamilyFor, loadFontFaces } from "./fonts.ts";
import type { FontFaceSource, TextMeasurer } from "./fonts.ts";
import { paintSnapshot } from "./paint.ts";
import type { PaintOptions } from "./paint.ts";

export interface RunPreviewOptions {
  lua: LuaRuntime;
  files: AddonFiles;
  measurer: TextMeasurer;
  addon: string;
  story: string | null;
  screen?: { width: number; height: number };
}

export type RunPreview = (options: RunPreviewOptions) => Promise<PreviewResult>;

export type PreviewState =
  | { status: "ready"; result: PreviewResult }
  | { status: "failed"; result: null; message: string };

declare global {
  interface Window {
    __preview?: PreviewState;
  }
}

export interface PageDependencies {
  runPreview: RunPreview;
  createLua: () => Promise<LuaRuntime>;
  paint?: PaintOptions;
  fontFaces?: readonly FontFaceSource[];
}

export function createHttpAddonFiles(origin: string): AddonFiles {
  return {
    async readText(path) {
      const response = await fetch(`${origin}/addons/${path.split("/").map(encodeURIComponent).join("/")}`);
      return response.ok ? response.text() : null;
    },
    async list(prefix) {
      const response = await fetch(`${origin}/addons-list?prefix=${encodeURIComponent(prefix)}`);
      return (await response.json()) as string[];
    },
  };
}

/**
 * Runs the addon named by the page's query string, paints the result into
 * `container` and publishes the outcome on `window.__preview`.
 */
export async function startPreviewPage(dependencies: PageDependencies, container: HTMLElement): Promise<void> {
  const query = new URLSearchParams(window.location.search);
  const addon = query.get("addon");
  try {
    if (addon === null) throw new Error("missing addon query parameter");
    await loadFontFaces(dependencies.fontFaces ?? []);
    const result = await dependencies.runPreview({
      lua: await dependencies.createLua(),
      files: createHttpAddonFiles(window.location.origin),
      measurer: createDomTextMeasurer(defaultFontFamilyFor),
      addon,
      story: query.get("story"),
    });
    paintSnapshot(result.snapshot, container, dependencies.paint);
    window.__preview = { status: "ready", result };
  } catch (error) {
    window.__preview = { status: "failed", result: null, message: error instanceof Error ? error.message : String(error) };
  }
}
