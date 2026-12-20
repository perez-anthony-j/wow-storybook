import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runPreviewCommand } from "../src/preview.ts";
import { startPreviewServer } from "../src/server.ts";

const FAKE_ENTRY = fileURLToPath(new URL("./fixtures/fakeEntry.ts", import.meta.url));
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const pngSize = (png: Buffer): { width: number; height: number } => ({
  width: png.readUInt32BE(16),
  height: png.readUInt32BE(20),
});

const OVERLAP_LINE =
  "- FixtureTitle (FixturePanel > FixtureTitle) overlaps FixtureSubtitle (FixturePanel > FixtureSubtitle) at 430,440 150x20";

let workDir = "";
let addonsRoot = "";

beforeAll(async () => {
  workDir = await mkdtemp(join(tmpdir(), "wow-storybook-"));
  addonsRoot = join(workDir, "AddOns");
  await mkdir(join(addonsRoot, "Fixture", "stories"), { recursive: true });
});

afterAll(async () => {
  await rm(workDir, { recursive: true, force: true });
});

describe("addon routes", () => {
  it("lists and reads files and refuses paths outside the root", async () => {
    await writeFile(join(addonsRoot, "Fixture", "Fixture.toc"), "## Title: Fixture\n");
    await writeFile(join(addonsRoot, "Fixture", "stories", "a.story.lua"), "");
    const server = await startPreviewServer({ addonsRoot, entry: FAKE_ENTRY });
    try {
      const read = await fetch(`${server.url}/addons/Fixture/Fixture.toc`);
      expect(await read.text()).toBe("## Title: Fixture\n");
      const missing = await fetch(`${server.url}/addons/Fixture/none.lua`);
      expect(missing.status).toBe(404);
      const list = await fetch(`${server.url}/addons-list?prefix=Fixture`);
      expect((await list.json()) as string[]).toEqual(["Fixture/Fixture.toc", "Fixture/stories/a.story.lua"]);
      const escape = await fetch(`${server.url}/addons/..%2Fsecret`);
      expect(escape.status).toBe(403);
      const listEscape = await fetch(`${server.url}/addons-list?prefix=..`);
      expect(listEscape.status).toBe(403);
    } finally {
      await server.close();
    }
  });
});

describe("preview command", () => {
  it("writes a PNG and a report naming the fixture frames", async () => {
    const out = join(workDir, "ok.png");
    const json = join(workDir, "ok.json");
    const reportFile = join(workDir, "ok.txt");
    const result = await runPreviewCommand({
      addonDir: join(addonsRoot, "Fixture"),
      story: "basic",
      out,
      json,
      report: reportFile,
      entry: FAKE_ENTRY,
    });
    expect(result.exitCode).toBe(0);
    const png = await readFile(out);
    expect(png.subarray(0, 8)).toEqual(PNG_SIGNATURE);
    expect(pngSize(png)).toEqual({ width: 1366, height: 768 });
    const lines = result.text.split("\n");
    expect(lines).toContain("Layout report: Fixture / basic");
    expect(lines).toContain("Errors (0):");
    expect(lines).toContain("Overlaps (1):");
    expect(lines).toContain(OVERLAP_LINE);
    expect(lines).toContain("Frame tree (4 nodes, 0 unresolved):");
    expect(lines).toContain("FixturePanel Frame 400,300 300x200");
    expect(lines).toContain("  FixtureTitle FontString 420,440 160x24");
    expect(lines).toContain("  FixtureSubtitle FontString 430,436 160x24");
    expect(await readFile(reportFile, "utf8")).toBe(`${result.text}\n`);
    expect(JSON.parse(await readFile(json, "utf8")).addon).toBe("Fixture");
  }, 120_000);

  it("exits non-zero on Lua errors and still writes the PNG and report", async () => {
    const out = join(workDir, "broken.png");
    const reportFile = join(workDir, "broken.txt");
    const result = await runPreviewCommand({
      addonDir: join(addonsRoot, "Fixture"),
      story: "broken",
      out,
      report: reportFile,
      entry: FAKE_ENTRY,
    });
    expect(result.exitCode).toBe(1);
    const png = await readFile(out);
    expect(png.subarray(0, 8)).toEqual(PNG_SIGNATURE);
    expect(pngSize(png)).toEqual({ width: 1366, height: 768 });
    const lines = (await readFile(reportFile, "utf8")).split("\n");
    expect(lines).toContain("Layout report: Fixture / broken");
    expect(lines).toContain("Errors (1):");
    expect(lines).toContain("- attempt to index a nil value at Fixture/Main.lua:7 phase=story");
  }, 120_000);
});
