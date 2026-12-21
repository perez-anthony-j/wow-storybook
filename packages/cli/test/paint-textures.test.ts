import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import type { Browser } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runPreviewCommand } from "../src/preview.ts";
import { startPreviewServer } from "../src/server.ts";

const TEXTURE_ENTRY = fileURLToPath(new URL("./fixtures/textureEntry.ts", import.meta.url));

type Pixel = [number, number, number];

let workDir = "";
let browser: Browser;

beforeAll(async () => {
  workDir = await mkdtemp(join(tmpdir(), "wow-storybook-paint-"));
  browser = await chromium.launch();
});

afterAll(async () => {
  await browser.close();
  await rm(workDir, { recursive: true, force: true });
});

async function pixelsOf(png: Buffer, points: ReadonlyArray<readonly [number, number]>): Promise<Pixel[]> {
  const page = await browser.newPage();
  try {
    return await page.evaluate(
      async ([data, at]) => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext("2d");
        if (context === null) throw new Error("2d canvas context unavailable");
        context.drawImage(image, 0, 0);
        return at.map(([x, y]): Pixel => {
          const [r = 0, g = 0, b = 0] = context.getImageData(x, y, 1, 1).data;
          return [r, g, b];
        });
      },
      [png.toString("base64"), points] as const,
    );
  } finally {
    await page.close();
  }
}

const near = (actual: Pixel, expected: Pixel): boolean => actual.every((value, index) => Math.abs(value - (expected[index] ?? 0)) <= 2);

const RED: Pixel = [255, 0, 0];
const BLUE: Pixel = [0, 0, 255];
const BLACK: Pixel = [0, 0, 0];

describe("texture painting", () => {
  it("paints tiling, repeat wrapping, rotation, blend mode, desaturation and vertex colour from the snapshot", async () => {
    const server = await startPreviewServer({ addonsRoot: workDir, entry: TEXTURE_ENTRY });
    const page = await browser.newPage({ viewport: { width: 64, height: 80 }, deviceScaleFactor: 1 });
    try {
      await page.goto(`${server.url}/`);
      await page.waitForSelector("body[data-painted]");
      const rows = [[4, 28], [2, 6, 10, 14], [4, 12, 20, 28], [4, 28], [28], [4], [4]];
      const sampled = await pixelsOf(
        await page.screenshot(),
        rows.flatMap((xs, index) => xs.map((x) => [x, index * 10 + 2] as const)),
      );
      const [added = BLACK, grey = BLACK, tinted = BLACK] = sampled.slice(12);
      expect(sampled.slice(0, 2)).toEqual([RED, BLUE]);
      expect(sampled.slice(2, 6)).toEqual([RED, BLUE, RED, BLUE]);
      expect(sampled.slice(6, 10)).toEqual([RED, BLUE, RED, BLUE]);
      expect(sampled.slice(10, 12)).toEqual([BLUE, RED]);
      expect(near(added, [128, 0, 255])).toBe(true);
      expect(grey[0]).toBeGreaterThan(0);
      expect(new Set(grey).size).toBe(1);
      expect(near(tinted, [128, 0, 0])).toBe(true);
    } finally {
      await page.close();
      await server.close();
    }
  }, 60_000);

  it("paints an addon's own TGA file through the real engine and leaves missing art as a placeholder", async () => {
    const addonDir = join(workDir, "Art");
    await mkdir(join(addonDir, "Media"), { recursive: true });
    const header = [0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 1, 0, 24, 0x20];
    await writeFile(join(addonDir, "Media", "pair.tga"), Uint8Array.from([...header, 0, 0, 255, 255, 0, 0]));
    await writeFile(join(addonDir, "Art.toc"), "## Interface: 16001\n## Title: Art\nArt.lua\n");
    await writeFile(
      join(addonDir, "Art.lua"),
      [
        'local art = UIParent:CreateTexture(nil, "ARTWORK")',
        "art:SetSize(40, 20)",
        'art:SetPoint("TOPLEFT", 0, 0)',
        'art:SetTexture("Interface\\\\AddOns\\\\Art\\\\Media\\\\PAIR")',
        'local missing = UIParent:CreateTexture(nil, "ARTWORK")',
        "missing:SetSize(40, 20)",
        'missing:SetPoint("TOPLEFT", 0, -40)',
        'missing:SetTexture("Interface\\\\AddOns\\\\Art\\\\Media\\\\absent")',
        "",
      ].join("\n"),
    );
    const out = join(workDir, "art.png");
    const result = await runPreviewCommand({ addonDir, out, full: true });
    expect(result.report.errors).toEqual([]);
    const [left, right, placeholder] = await pixelsOf(await readFile(out), [
      [4, 10],
      [36, 10],
      [20, 50],
    ]);
    expect(left).toEqual(RED);
    expect(right).toEqual(BLUE);
    expect(placeholder).not.toEqual(RED);
    expect(placeholder).not.toEqual(BLUE);
  }, 120_000);

  it("reports why an addon's texture file could not be decoded", async () => {
    const addonDir = join(workDir, "Broken");
    await mkdir(join(addonDir, "Media"), { recursive: true });
    await writeFile(join(addonDir, "Media", "bad.tga"), Uint8Array.from([1, 2, 3]));
    await writeFile(join(addonDir, "Broken.toc"), "## Interface: 16001\n## Title: Broken\nBroken.lua\n");
    await writeFile(
      join(addonDir, "Broken.lua"),
      ['local art = UIParent:CreateTexture(nil, "ARTWORK")', "art:SetSize(40, 20)", 'art:SetPoint("TOPLEFT", 0, 0)', 'art:SetTexture("Interface\\\\AddOns\\\\Broken\\\\Media\\\\bad")', ""].join("\n"),
    );
    const result = await runPreviewCommand({ addonDir, out: join(workDir, "broken.png"), full: true });
    expect(result.report.textureFailures).toHaveLength(1);
    expect(result.report.textureFailures?.[0]?.texture.toLowerCase()).toContain("media\\bad");
    expect(result.text).toContain("Textures not loaded (1):");
  }, 120_000);

  it("paints an addon's own uncompressed BLP file", async () => {
    const addonDir = join(workDir, "Blp");
    await mkdir(join(addonDir, "Media"), { recursive: true });
    const blp = Buffer.alloc(1172 + 8);
    blp.write("BLP2", 0, "latin1");
    blp.writeUInt32LE(1, 4);
    blp.writeUInt8(3, 8);
    blp.writeUInt8(8, 9);
    blp.writeUInt32LE(2, 12);
    blp.writeUInt32LE(1, 16);
    blp.writeUInt32LE(1172, 20);
    blp.writeUInt32LE(8, 84);
    Buffer.from([0, 0, 255, 255, 255, 0, 0, 255]).copy(blp, 1172);
    await writeFile(join(addonDir, "Media", "pair.blp"), blp);
    await writeFile(join(addonDir, "Blp.toc"), "## Interface: 16001\n## Title: Blp\nBlp.lua\n");
    await writeFile(
      join(addonDir, "Blp.lua"),
      ['local art = UIParent:CreateTexture(nil, "ARTWORK")', "art:SetSize(40, 20)", 'art:SetPoint("TOPLEFT", 0, 0)', 'art:SetTexture("Interface\\\\AddOns\\\\Blp\\\\Media\\\\pair")', ""].join("\n"),
    );
    const out = join(workDir, "blp.png");
    const result = await runPreviewCommand({ addonDir, out, full: true });
    expect(result.report.errors).toEqual([]);
    expect(await pixelsOf(await readFile(out), [[4, 10], [36, 10]])).toEqual([RED, BLUE]);
  }, 120_000);
});
