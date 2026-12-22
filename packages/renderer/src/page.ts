import {
  API_DOCS_FILE,
  ATLASES_FILE,
  ApiDocsSchema,
  AtlasesSchema,
  CLIENT_ADDONS_DIRECTORY,
  FileListSchema,
  FileTextsSchema,
  GLOBAL_STRINGS_FILE,
  GlobalStringsSchema,
  UI_COLORS_FILE,
  UiColorsSchema,
  type AddonFiles,
  type ApiDocs,
  type Atlases,
  type GlobalStrings,
  type LuaRuntime,
  type PreviewResult,
  type TextureFailure,
  type UiColor,
} from "@wow-storybook/contracts";
import { CLIENT_FONT_FILES, createDomTextMeasurer, defaultFontFamilyFor, loadFontFaces } from "./fonts.ts";
import { clientLoadOrder, type TextMeasurer } from "@wow-storybook/engine";
import { paintSnapshot } from "./paint.ts";
import type { PaintOptions } from "./paint.ts";
import { loadTextures } from "./textures.ts";

export interface RunPreviewOptions {
  lua: LuaRuntime;
  files: AddonFiles;
  measurer: TextMeasurer;
  addon: string;
  story: string | null;
  screen?: { width: number; height: number };
  apiDocs?: ApiDocs;
  globalStrings?: GlobalStrings;
  uiColors?: readonly UiColor[];
  atlases?: Atlases;
}

export type RunPreview = (options: RunPreviewOptions) => Promise<PreviewResult>;

export type PreviewState =
  | { status: "ready"; result: PreviewResult; textureFailures: TextureFailure[] }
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
      return response.ok ? FileListSchema.parse(await response.json()) : [];
    },
  };
}

function memoryAddonFiles(files: Readonly<Record<string, string>>): AddonFiles {
  return {
    readText: async (path) => files[path] ?? null,
    list: async (prefix) => Object.keys(files).filter((path) => path.startsWith(prefix)),
  };
}

async function fetchFiles(url: string, token: string): Promise<Record<string, string> | null> {
  const response = await fetch(url, { headers: { "x-preview-token": token } });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return FileTextsSchema.parse(await response.json());
}

/**
 * `files` with the client's own addons under `__client__/` answered from
 * memory, fetched in two requests: every client TOC, then the files of the
 * addons {@link clientLoadOrder} picks from them. `files` itself when the
 * server has no client data.
 */
async function withClientCode(files: AddonFiles, origin: string, token: string): Promise<AddonFiles> {
  const tocs = await fetchFiles(`${origin}/client-tocs`, token);
  if (tocs === null) return files;
  const prefix = `${CLIENT_ADDONS_DIRECTORY}/`;
  const { addons } = await clientLoadOrder(memoryAddonFiles(tocs));
  const folders = addons.map((addon) => addon.directory.addon.slice(prefix.length));
  const bundle = folders.length === 0 ? {} : await fetchFiles(`${origin}/client-bundle?addons=${encodeURIComponent(folders.join(","))}`, token);
  const client = memoryAddonFiles({ ...tocs, ...bundle });
  return {
    readText: (path) => (path.startsWith(prefix) ? client.readText(path) : files.readText(path)),
    list: (listed) => (listed.startsWith(prefix) ? client.list(listed) : files.list(listed)),
  };
}

export async function fetchClientTable<T>(origin: string, token: string, file: string, schema: { parse(value: unknown): T }): Promise<T | null> {
  const url = `${origin}/client/${file}`;
  const response = await fetch(`${url}?token=${token}`);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return schema.parse(await response.json());
}

/**
 * Loads the client fonts the server has, runs the addon named by the page's
 * query string, loads the textures its snapshot names, paints the result
 * into `container` and publishes the outcome on `window.__preview`.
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
    const { origin } = window.location;
    const [files, apiDocs, globalStrings, uiColors, atlases] = await Promise.all([
      withClientCode(createHttpAddonFiles(origin, token), origin, token),
      fetchClientTable(origin, token, API_DOCS_FILE, ApiDocsSchema),
      fetchClientTable(origin, token, GLOBAL_STRINGS_FILE, GlobalStringsSchema),
      fetchClientTable(origin, token, UI_COLORS_FILE, UiColorsSchema),
      fetchClientTable(origin, token, ATLASES_FILE, AtlasesSchema),
    ]);
    const result = await dependencies.runPreview({
      lua: await dependencies.createLua(),
      files,
      measurer: createDomTextMeasurer(defaultFontFamilyFor),
      addon,
      story: query.get("story"),
      ...(apiDocs === null ? {} : { apiDocs }),
      ...(globalStrings === null ? {} : { globalStrings }),
      ...(uiColors === null ? {} : { uiColors }),
      ...(atlases === null ? {} : { atlases }),
    });
    const textures = await loadTextures(result.snapshot, files, origin, token);
    paintSnapshot(result.snapshot, container, { resolveTexture: (name) => textures.images.get(name) ?? null, ...dependencies.paint });
    window.__preview = { status: "ready", result, textureFailures: textures.failures };
  } catch (error) {
    window.__preview = { status: "failed", result: null, message: error instanceof Error ? error.message : String(error) };
  }
}
