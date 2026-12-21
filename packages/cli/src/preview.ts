import { writeFile } from "node:fs/promises";
import { basename, dirname, relative, resolve } from "node:path";
import { chromium } from "playwright";
import type { LayoutReport } from "@wow-storybook/contracts";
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
  timeoutMs?: number;
}

export interface PreviewCommandResult {
  exitCode: number;
  report: LayoutReport;
  text: string;
}

const PAGE_TIMEOUT_MS = 60_000;

async function renderPage(
  url: string,
  out: string,
  timeoutMs: number,
): Promise<Extract<PreviewState, { status: "ready" }>> {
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
    await writeFile(out, await page.locator("#preview-root").screenshot({ type: "png" }));
    return state;
  } finally {
    await browser.close();
  }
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
  });
  try {
    const query = new URLSearchParams({ addon });
    if (options.story !== undefined) query.set("story", options.story);
    const { result } = await renderPage(`${server.url}/?${query}#token=${server.token}`, options.out, options.timeoutMs ?? PAGE_TIMEOUT_MS);
    const report = buildReport({
      addon: result.addon,
      story: result.story ?? "(none)",
      clientBuild: null,
      snapshot: result.snapshot,
      errors: result.errors,
      notModelled: result.notModelled,
      ...(result.client === undefined ? {} : { client: result.client }),
    });
    const text = formatReport(report);
    if (options.report !== undefined) await writeFile(options.report, `${text}\n`);
    if (options.json !== undefined) await writeFile(options.json, `${JSON.stringify(report, null, 2)}\n`);
    return { exitCode: result.errors.length > 0 ? 1 : 0, report, text };
  } finally {
    await server.close();
  }
}

