import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { request } from "node:http";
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

interface Raw {
  status: number;
  body: string;
}

const raw = (url: string, path: string, headers: Record<string, string> = {}): Promise<Raw> =>
  new Promise((done, fail) => {
    const { hostname, port } = new URL(url);
    const req = request({ hostname, port, path, headers: { host: `${hostname}:${port}`, ...headers } }, (response) => {
      const chunks: Buffer[] = [];
      response.on("data", (chunk: Buffer) => chunks.push(chunk));
      response.on("end", () => done({ status: response.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", fail);
    req.end();
  });

const forbidden = { status: 403, body: "forbidden" };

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
    const auth = { "x-preview-token": server.token };
    try {
      expect(await raw(server.url, "/addons/Fixture/Fixture.toc", auth)).toEqual({ status: 200, body: "## Title: Fixture\n" });
      expect(await raw(server.url, "/addons/Fixture/none.lua", auth)).toEqual({ status: 404, body: "not found" });
      expect(await raw(server.url, "/addons-list?prefix=Fixture", auth)).toEqual({
        status: 200,
        body: JSON.stringify(["Fixture/Fixture.toc", "Fixture/stories/a.story.lua"]),
      });
      expect(await raw(server.url, "/addons/..%2Fsecret", auth)).toEqual({ status: 403, body: "forbidden" });
      expect(await raw(server.url, "/addons-list?prefix=..", auth)).toEqual({ status: 403, body: "forbidden" });
    } finally {
      await server.close();
    }
  });
});

describe("addon route hardening", () => {
  let outside = "";

  beforeAll(async () => {
    outside = join(workDir, "outside");
    await mkdir(outside, { recursive: true });
    await writeFile(join(outside, "secret.txt"), "secret");
    await writeFile(join(workDir, "x"), "x");
    await mkdir(join(addonsRoot, "Sibling"), { recursive: true });
    await writeFile(join(addonsRoot, "Sibling", "Sibling.toc"), "## Title: Sibling\n");
    await writeFile(join(addonsRoot, "Fixture", "Fixture.toc"), "## Title: Fixture\n");
    await symlink(join(outside, "secret.txt"), join(addonsRoot, "Fixture", "link.txt"));
    await symlink(outside, join(addonsRoot, "Fixture", "linkdir"));
    await symlink(join(addonsRoot, "Fixture", "Fixture.toc"), join(addonsRoot, "Fixture", "inner.toc"));
  });

  it.each([
    ["/addons/../x"],
    ["/addons/%2e%2e/x"],
    ["/addons/..%5cx"],
    ["/addons/%2e%2e%5cx"],
    ["/addons//etc/passwd"],
    ["/addons/Fixture/%00"],
    ["/addons/%E0%A4%A"],
  ])("refuses %s", async (path) => {
    const server = await startPreviewServer({ addonsRoot, entry: FAKE_ENTRY });
    try {
      expect(await raw(server.url, path, { "x-preview-token": server.token })).toEqual(forbidden);
    } finally {
      await server.close();
    }
  });

  it("refuses symlinks that leave the root and omits them from listings", async () => {
    const server = await startPreviewServer({ addonsRoot, entry: FAKE_ENTRY });
    const auth = { "x-preview-token": server.token };
    try {
      expect(await raw(server.url, "/addons/Fixture/link.txt", auth)).toEqual(forbidden);
      expect(await raw(server.url, "/addons/Fixture/linkdir/secret.txt", auth)).toEqual(forbidden);
      expect(await raw(server.url, "/addons-list?prefix=Fixture/linkdir", auth)).toEqual(forbidden);
      expect(await raw(server.url, "/addons/Fixture/inner.toc", auth)).toEqual({ status: 200, body: "## Title: Fixture\n" });
      expect(await raw(server.url, "/addons-list?prefix=Fixture", auth)).toEqual({
        status: 200,
        body: JSON.stringify(["Fixture/Fixture.toc", "Fixture/inner.toc", "Fixture/stories/a.story.lua"]),
      });
    } finally {
      await server.close();
    }
  });

  it("refuses a Host header other than 127.0.0.1 or localhost on the bound port", async () => {
    const server = await startPreviewServer({ addonsRoot, entry: FAKE_ENTRY });
    const auth = { "x-preview-token": server.token };
    const port = new URL(server.url).port;
    try {
      expect(await raw(server.url, "/addons/Fixture/Fixture.toc", { ...auth, host: `evil.example:${port}` })).toEqual(forbidden);
      expect(await raw(server.url, "/addons/Fixture/Fixture.toc", { ...auth, host: "127.0.0.1" })).toEqual(forbidden);
      expect(await raw(server.url, "/", { host: `evil.example:${port}` })).toEqual(forbidden);
      expect((await raw(server.url, "/addons/Fixture/Fixture.toc", { ...auth, host: `localhost:${port}` })).status).toBe(200);
    } finally {
      await server.close();
    }
  });

  it("requires the per-run token on both addon routes", async () => {
    const server = await startPreviewServer({ addonsRoot, entry: FAKE_ENTRY });
    try {
      expect(server.token).toMatch(/^[0-9a-f]{64}$/);
      for (const path of ["/addons/Fixture/Fixture.toc", "/addons-list?prefix=Fixture"]) {
        expect(await raw(server.url, path)).toEqual(forbidden);
        expect(await raw(server.url, path, { "x-preview-token": "0".repeat(64) })).toEqual(forbidden);
        expect(await raw(server.url, path, { "x-preview-token": "short" })).toEqual(forbidden);
        expect((await raw(server.url, path, { "x-preview-token": server.token })).status).toBe(200);
      }
      expect((await raw(server.url, "/")).status).toBe(200);
    } finally {
      await server.close();
    }
  });

  it("serves only the scoped addon directory", async () => {
    const server = await startPreviewServer({ addonsRoot, scope: "Fixture", entry: FAKE_ENTRY });
    const auth = { "x-preview-token": server.token };
    try {
      expect(await raw(server.url, "/addons/Fixture/Fixture.toc", auth)).toEqual({ status: 200, body: "## Title: Fixture\n" });
      expect(await raw(server.url, "/addons/Sibling/Sibling.toc", auth)).toEqual(forbidden);
      expect(await raw(server.url, "/addons-list?prefix=Sibling", auth)).toEqual(forbidden);
    } finally {
      await server.close();
    }
  });
});

describe("shipped fakes and client data routes", () => {
  it("serves the shipped fakes under the __fakes__ prefix", async () => {
    const server = await startPreviewServer({ addonsRoot, scope: "Fixture", entry: FAKE_ENTRY });
    const auth = { "x-preview-token": server.token };
    try {
      const listed = JSON.parse((await raw(server.url, "/addons-list?prefix=__fakes__/", auth)).body) as string[];
      expect(listed.length).toBeGreaterThan(0);
      expect(listed.every((path) => path.startsWith("__fakes__/") && path.endsWith(".lua"))).toBe(true);
      expect((await raw(server.url, `/addons/${listed[0]}`, auth)).status).toBe(200);
      expect(await raw(server.url, "/addons/__fakes__/../src/index.ts", auth)).toEqual(forbidden);
      expect(await raw(server.url, `/addons/${listed[0]}`)).toEqual(forbidden);
    } finally {
      await server.close();
    }
  });

  it("serves client data files to requests carrying the token in the query", async () => {
    const clientData = join(workDir, "client");
    await mkdir(join(clientData, "Fonts"), { recursive: true });
    await writeFile(join(clientData, "Fonts", "frizqt__.ttf"), "font bytes");
    await writeFile(join(workDir, "outside.txt"), "outside");
    const server = await startPreviewServer({ addonsRoot, entry: FAKE_ENTRY, clientData });
    try {
      expect(await raw(server.url, `/client/Fonts/frizqt__.ttf?token=${server.token}`)).toEqual({ status: 200, body: "font bytes" });
      expect(await raw(server.url, "/client/Fonts/frizqt__.ttf")).toEqual(forbidden);
      expect(await raw(server.url, `/client/Fonts/frizqt__.ttf?token=${"0".repeat(64)}`)).toEqual(forbidden);
      expect(await raw(server.url, `/client/..%2Foutside.txt?token=${server.token}`)).toEqual(forbidden);
      expect((await raw(server.url, `/client/Fonts/absent.ttf?token=${server.token}`)).status).toBe(404);
    } finally {
      await server.close();
    }
  });

  it("does not serve workspace files outside the packages through Vite, and sends no CORS headers", async () => {
    const workspace = fileURLToPath(new URL("../../..", import.meta.url));
    const server = await startPreviewServer({ addonsRoot, entry: FAKE_ENTRY });
    try {
      const outside = await fetch(`${server.url}/@fs${workspace}package.json`, { headers: { origin: "http://localhost:3000" } });
      expect(outside.status).toBe(403);
      const inside = await fetch(`${server.url}/@fs${workspace}packages/renderer/src/order.ts`, { headers: { origin: "http://localhost:3000" } });
      expect(inside.status).toBe(200);
      expect(inside.headers.get("access-control-allow-origin")).toBeNull();
    } finally {
      await server.close();
    }
  });

  it("answers not found on the client route when no client data was given, and refuses it without the token", async () => {
    const server = await startPreviewServer({ addonsRoot, entry: FAKE_ENTRY });
    try {
      expect(await raw(server.url, `/client/Fonts/frizqt__.ttf?token=${server.token}`)).toEqual({ status: 404, body: "not found" });
      expect(await raw(server.url, "/client/Fonts/frizqt__.ttf?token=wrong")).toEqual(forbidden);
    } finally {
      await server.close();
    }
  });
});

describe("preview command", () => {
  it("writes a PNG of the addon's window and a report naming the fixture frames", async () => {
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
    expect(pngSize(png)).toEqual({ width: 316, height: 216 });
    const lines = result.text.split("\n");
    expect(lines).toContain("Layout report: Fixture / basic");
    expect(lines).toContain(`- ${out}: FixturePanel 316x216 at 392,292`);
    expect(lines).toContain("Errors (0):");
    expect(lines).toContain("Not modelled (1):");
    expect(lines).toContain("- <Animations> at Fixture/Frames.xml:4 x2");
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
    expect(pngSize(png)).toEqual({ width: 316, height: 216 });
    const lines = (await readFile(reportFile, "utf8")).split("\n");
    expect(lines).toContain("Layout report: Fixture / broken");
    expect(lines).toContain("Errors (1):");
    expect(lines).toContain("- attempt to index a nil value at Fixture/Main.lua:7 phase=story");
  }, 120_000);

  it("writes the whole screen and every node with full", async () => {
    const out = join(workDir, "full.png");
    const result = await runPreviewCommand({ addonDir: join(addonsRoot, "Fixture"), story: "basic", out, entry: FAKE_ENTRY, full: true });
    expect(pngSize(await readFile(out))).toEqual({ width: 1366, height: 768 });
    expect(result.text.split("\n")).toContain(`- ${out}: the whole screen 1365.33x768`);
  }, 120_000);

  it("writes one image per window, the largest at the given path and the others after their names or places", async () => {
    const addonDir = join(addonsRoot, "Windows");
    await mkdir(addonDir, { recursive: true });
    await writeFile(join(addonDir, "Windows.toc"), "## Interface: 16001\nWindows.lua\n");
    await writeFile(
      join(addonDir, "Windows.lua"),
      [
        'CreateFrame("Frame", "WindowsMain", UIParent):SetSize(300, 200)',
        'WindowsMain:SetPoint("BOTTOMLEFT", 100, 50)',
        'local small = CreateFrame("Frame", "WindowsSmall", UIParent)',
        'small:SetSize(40, 30)',
        'small:SetPoint("BOTTOMLEFT", 600, 400)',
        'local unnamed = CreateFrame("Frame", nil, UIParent)',
        'unnamed:SetSize(20, 10)',
        'unnamed:SetPoint("BOTTOMLEFT", 700, 400)',
        'CreateFrame("Frame", "WindowsClosed", UIParent):Hide()',
        "",
      ].join("\n"),
    );
    const out = join(workDir, "windows.png");
    const result = await runPreviewCommand({ addonDir, out });
    expect(pngSize(await readFile(out))).toEqual({ width: 316, height: 216 });
    expect(pngSize(await readFile(join(workDir, "windows.WindowsSmall.png")))).toEqual({ width: 56, height: 46 });
    expect(pngSize(await readFile(join(workDir, "windows.3.png")))).toEqual({ width: 36, height: 26 });
    const lines = result.text.split("\n");
    expect(lines).toContain("Images (3):");
    expect(lines).toContain(`- ${out}: WindowsMain 316x216 at 92,42`);
    expect(lines).toContain(`- ${join(workDir, "windows.WindowsSmall.png")}: WindowsSmall 56x46 at 592,392`);
  }, 120_000);

  it("writes no image and says what to do when the addon shows no window", async () => {
    const addonDir = join(addonsRoot, "Closed");
    await mkdir(addonDir, { recursive: true });
    await writeFile(join(addonDir, "Closed.toc"), "## Interface: 16001\nClosed.lua\n");
    await writeFile(join(addonDir, "Closed.lua"), 'CreateFrame("Frame", "ClosedWindow", UIParent):Hide()\n');
    const out = join(workDir, "closed.png");
    const result = await runPreviewCommand({ addonDir, out });
    await expect(readFile(out)).rejects.toThrow();
    expect(result.report.images).toEqual([]);
    expect(result.text).toContain("No window: Closed has no visible top-level frame after story (none), so no image was written.");
  }, 120_000);

  it("runs an addon through the real engine in the default page", async () => {
    const addonDir = join(addonsRoot, "Real");
    await mkdir(addonDir, { recursive: true });
    await writeFile(join(addonDir, "Real.toc"), "## Interface: 16001\n## Title: Real\nReal.lua\n");
    await writeFile(
      join(addonDir, "Real.lua"),
      [
        'local panel = CreateFrame("Frame", "RealPanel", UIParent)',
        "panel:SetSize(300, 200)",
        'panel:SetPoint("BOTTOMLEFT", 100, 50)',
        'local inner = CreateFrame("Frame", "RealInner", panel)',
        'inner:SetPoint("TOPLEFT", 10, -10)',
        'inner:SetPoint("BOTTOMRIGHT", -10, 10)',
        "",
      ].join("\n"),
    );
    const out = join(workDir, "real.png");
    const result = await runPreviewCommand({ addonDir, out });
    expect(result.report.errors).toEqual([]);
    expect(result.exitCode).toBe(0);
    expect((await readFile(out)).subarray(0, 8)).toEqual(PNG_SIGNATURE);
    const lines = result.text.split("\n");
    expect(lines).toContain("  RealPanel Frame 100,50 300x200");
    expect(lines).toContain("    RealInner Frame 110,60 280x180");
  }, 120_000);

  it("gives the addon the global strings and UI colours found in the client data", async () => {
    const addonDir = join(addonsRoot, "Tables");
    const clientData = join(workDir, "client-tables");
    await mkdir(addonDir, { recursive: true });
    await mkdir(clientData, { recursive: true });
    await writeFile(join(clientData, "global-strings.json"), JSON.stringify({ TABLES_TEST_LABEL: "twelve chars" }));
    await writeFile(join(clientData, "ui-colors.json"), JSON.stringify([{ baseTag: "TABLES_TEST_COLOR", color: { r: 0.5, g: 0, b: 0, a: 1 } }]));
    await writeFile(join(addonDir, "Tables.toc"), "## Interface: 16001\n## Title: Tables\nTables.lua\n");
    await writeFile(
      join(addonDir, "Tables.lua"),
      [
        'local panel = CreateFrame("Frame", "TablesPanel", UIParent)',
        "local first = C_UIColor.GetColors()[1]",
        "panel:SetSize(#TABLES_TEST_LABEL, first.color.r * 100 + #first.baseTag)",
        'panel:SetPoint("BOTTOMLEFT", 0, 0)',
        "",
      ].join("\n"),
    );
    const result = await runPreviewCommand({ addonDir, out: join(workDir, "tables.png"), clientData });
    expect(result.report.errors).toEqual([]);
    expect(result.text.split("\n")).toContain("  TablesPanel Frame 0,0 12x67");
  }, 120_000);
});
