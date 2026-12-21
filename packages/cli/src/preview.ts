import { writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, relative, resolve } from "node:path";
import { chromium } from "playwright";
import type { FrameSnapshot, LayoutReport, PreviewImage, PreviewWindow, Rect } from "@wow-storybook/contracts";
import { InstallTextures } from "@wow-storybook/extract";
import type { PreviewState } from "@wow-storybook/renderer";
import { buildReport, formatReport } from "@wow-storybook/report";
import { startPreviewServer } from "./server.ts";

export interface PreviewCommandOptions {
  addonDir: string;
  story?: string;
  out: string;
  report?: string;
  json?: string;
  addonsRoot?: string;
  entry?: string;
  /** Extracted client data for one build; without it text renders in fallback fonts. */
  clientData?: string;
  /** The WoW install `clientData` was extracted from; with both, textures the client data has not cached are decoded from it into the cache. */
  install?: string;
  /** One image of the whole screen and every node in the report, instead of one image per window of the addon and the addon's nodes. */
  full?: boolean;
  timeoutMs?: number;
}

export interface PreviewCommandResult {
  exitCode: number;
  report: LayoutReport;
  text: string;
}

const PAGE_TIMEOUT_MS = 60_000;

type ReadyState = Extract<PreviewState, { status: "ready" }>;

/**
 * Where each window's image goes: the first (largest) at `out`, each other
 * beside it as `<out stem>.<frame name>.png`, or `<out stem>.<n>.png` with
 * its 1-based place in the list when the frame has no name.
 */
function windowImages(out: string, windows: readonly PreviewWindow[], snapshot: FrameSnapshot): PreviewImage[] {
  const names = new Map(snapshot.nodes.map((node) => [node.id, node.name]));
  const stem = join(dirname(out), basename(out, extname(out)));
  return windows.map((window, index) => {
    const name = names.get(window.id)?.replace(/[^\w-]/g, "_") ?? null;
    const path = index === 0 ? out : `${stem}.${name ?? index + 1}.png`;
    return { path, window: window.id, rect: window.rect };
  });
}

/** Runs the page at `url` until it reports, then writes each image `plan` gives for the result: the screen area of its `rect`, rounded out to whole pixels. */
async function renderPage(url: string, timeoutMs: number, plan: (state: ReadyState) => LayoutReport): Promise<LayoutReport> {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 });
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    const handle = await page
      .goto(url)
      .then(() => page.waitForFunction(() => window.__preview, undefined, { timeout: timeoutMs }))
      .catch((error: unknown) => {
        throw new Error(`preview page did not report a result: ${String(error)}\n${pageErrors.join("\n")}`);
      });
    const state = (await handle.jsonValue()) as PreviewState;
    if (state.status === "failed") throw new Error(`preview failed: ${state.message}`);
    const { width, height } = state.result.snapshot.screen;
    await page.setViewportSize({ width: Math.ceil(width), height: Math.ceil(height) });
    const root = await page.locator("#preview-root").boundingBox();
    if (root === null) throw new Error("preview page has no #preview-root to capture");
    const report = plan(state);
    for (const { path, rect } of report.images ?? []) await writeFile(path, await page.screenshot({ type: "png", clip: pixelClip(root, rect, height) }));
    return report;
  } finally {
    await browser.close();
  }
}

function pixelClip(root: { x: number; y: number }, rect: Rect, screenHeight: number): { x: number; y: number; width: number; height: number } {
  const left = Math.floor(rect.left);
  const top = Math.floor(screenHeight - rect.bottom - rect.height);
  const right = Math.ceil(rect.left + rect.width);
  const bottom = Math.ceil(screenHeight - rect.bottom);
  return { x: root.x + left, y: root.y + top, width: right - left, height: bottom - top };
}

/**
 * Runs one addon story in headless Chromium, writes the PNG (and optional
 * report files) and returns the report. `exitCode` is 1 when the addon,
 * its dependencies or its story recorded Lua errors; errors from the
 * client's own code do not count.
 */
export async function runPreviewCommand(options: PreviewCommandOptions): Promise<PreviewCommandResult> {
  const addonDir = resolve(options.addonDir);
  const addonsRoot = resolve(options.addonsRoot ?? dirname(addonDir));
  const addon = options.addonsRoot === undefined ? basename(addonDir) : relative(addonsRoot, addonDir);
  const server = await startPreviewServer({
    addonsRoot,
    ...(options.addonsRoot === undefined ? { scope: addon } : {}),
    ...(options.entry === undefined ? {} : { entry: options.entry }),
    ...(options.clientData === undefined ? {} : { clientData: options.clientData }),
    ...(options.clientData === undefined || options.install === undefined ? {} : { textures: new InstallTextures(options.install, options.clientData) }),
  });
  try {
    const query = new URLSearchParams({ addon });
    if (options.story !== undefined) query.set("story", options.story);
    const full = options.full === true;
    const report = await renderPage(`${server.url}/?${query}#token=${server.token}`, options.timeoutMs ?? PAGE_TIMEOUT_MS, ({ result, textureFailures }) => {
      const built = buildReport({
        addon: result.addon,
        story: result.story ?? "(none)",
        clientBuild: null,
        snapshot: result.snapshot,
        errors: result.errors,
        notModelled: result.notModelled,
        ...(result.client === undefined ? {} : { client: result.client }),
        scope: full ? "full" : "addon",
      });
      const screen = { left: 0, bottom: 0, ...result.snapshot.screen };
      const images = full ? [{ path: options.out, window: null, rect: screen }] : windowImages(options.out, built.windows ?? [], result.snapshot);
      return { ...built, images, ...(textureFailures.length === 0 ? {} : { textureFailures }) };
    });
    const text = formatReport(report);
    if (options.report !== undefined) await writeFile(options.report, `${text}\n`);
    if (options.json !== undefined) await writeFile(options.json, `${JSON.stringify(report, null, 2)}\n`);
    return { exitCode: report.errors.length > 0 ? 1 : 0, report, text };
  } finally {
    await server.close();
  }
}

