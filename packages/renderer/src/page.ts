import type { AddonFiles, LuaRuntime, PreviewResult } from "@wow-storybook/contracts";
import { CLIENT_FONT_FILES, createDomTextMeasurer, defaultFontFamilyFor, loadFontFaces } from "./fonts.ts";
import type { TextMeasurer } from "@wow-storybook/engine";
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
}

export function createHttpAddonFiles(origin: string, token: string): AddonFiles {
  const headers = { "x-preview-token": token };
  return {
    async readText(path) {
      const response = await fetch(`${origin}/addons/${path.split("/").map(encodeURIComponent).join("/")}`, { headers });
      return response.ok ? response.text() : null;
    },
    async list(prefix) {
      const response = await fetch(`${origin}/addons-list?prefix=${encodeURIComponent(prefix)}`, { headers });
      return (await response.json()) as string[];
    },
  };
}

/**
 * Loads the client fonts the server has, runs the addon named by the page's
 * query string, paints the result into `container` and publishes the
 * outcome on `window.__preview`.
 */
export async function startPreviewPage(dependencies: PageDependencies, container: HTMLElement): Promise<void> {
  const query = new URLSearchParams(window.location.search);
  const addon = query.get("addon");
  const token = new URLSearchParams(window.location.hash.slice(1)).get("token");
  try {
    if (addon === null) throw new Error("missing addon query parameter");
    if (token === null) throw new Error("missing token hash parameter");
    await loadFontFaces(
      CLIENT_FONT_FILES.map(([family, file]) => ({ family, url: `${window.location.origin}/client/Fonts/${file}?token=${token}` })),
    );
    const result = await dependencies.runPreview({
      lua: await dependencies.createLua(),
      files: createHttpAddonFiles(window.location.origin, token),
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
