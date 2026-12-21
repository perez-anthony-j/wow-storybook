import { chmod, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runPreviewCommand } from "../src/preview.ts";
import { startPreviewServer } from "../src/server.ts";

const FAKE_ENTRY = fileURLToPath(new URL("./fixtures/fakeEntry.ts", import.meta.url));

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
let clientData = "";

async function write(path: string, text: string): Promise<void> {
  await mkdir(join(path, ".."), { recursive: true });
  await writeFile(path, text);
}

beforeAll(async () => {
  workDir = await mkdtemp(join(tmpdir(), "wow-storybook-client-"));
  addonsRoot = join(workDir, "AddOns");
  clientData = join(workDir, "client");
  const code = join(clientData, "Interface", "addons");
  await write(join(addonsRoot, "Fixture", "Fixture.toc"), "## Title: Fixture\n");
  await write(join(code, "blizzard_one", "blizzard_one.toc"), "## Dependencies: Blizzard_Two\nOne.lua\n");
  await write(join(code, "blizzard_one", "one.lua"), "One = true\n");
  await write(join(code, "blizzard_one", "mainline", "deep.xml"), "<Ui/>\n");
  await write(join(code, "blizzard_one", "art.png"), "not text");
  await write(join(code, "blizzard_two", "blizzard_two.toc"), "Two.lua\n");
  await write(join(code, "blizzard_two", "two.lua"), "Two = true\n");
  await write(join(code, "blizzard_two", "nested", "inner.toc"), "## Title: not a top-level TOC\n");
  await write(join(workDir, "outside.lua"), "secret\n");
  await symlink(join(workDir, "outside.lua"), join(code, "blizzard_two", "escape.lua"));
  await write(join(workDir, "outside.toc"), "## Title: outside\n");
  await symlink(join(workDir, "outside.toc"), join(code, "blizzard_two", "escape.toc"));
});

afterAll(async () => {
  await rm(workDir, { recursive: true, force: true });
});

describe("client code routes", () => {
  it("serves every client addon's top-level TOC in one response", async () => {
    const server = await startPreviewServer({ addonsRoot, scope: "Fixture", clientData, entry: FAKE_ENTRY });
    try {
      const response = await raw(server.url, "/client-tocs", { "x-preview-token": server.token });
      expect(response.status).toBe(200);
      expect(JSON.parse(response.body)).toEqual({
        "__client__/blizzard_one/blizzard_one.toc": "## Dependencies: Blizzard_Two\nOne.lua\n",
        "__client__/blizzard_two/blizzard_two.toc": "Two.lua\n",
      });
    } finally {
      await server.close();
    }
  });

  it("serves the Lua, XML and TOC files of the named client addons in one response, without files that leave the client data", async () => {
    const server = await startPreviewServer({ addonsRoot, scope: "Fixture", clientData, entry: FAKE_ENTRY });
    try {
      const response = await raw(server.url, "/client-bundle?addons=blizzard_one,blizzard_two", { "x-preview-token": server.token });
      expect(response.status).toBe(200);
      expect(JSON.parse(response.body)).toEqual({
        "__client__/blizzard_one/blizzard_one.toc": "## Dependencies: Blizzard_Two\nOne.lua\n",
        "__client__/blizzard_one/one.lua": "One = true\n",
        "__client__/blizzard_one/mainline/deep.xml": "<Ui/>\n",
        "__client__/blizzard_two/blizzard_two.toc": "Two.lua\n",
        "__client__/blizzard_two/two.lua": "Two = true\n",
        "__client__/blizzard_two/nested/inner.toc": "## Title: not a top-level TOC\n",
      });
    } finally {
      await server.close();
    }
  });

  it.each([["blizzard_none"], [".."], ["blizzard_one/mainline"], ["blizzard_one,..%2F..%2FAddOns"], [""]])(
    "refuses a bundle naming %s",
    async (addons) => {
      const server = await startPreviewServer({ addonsRoot, clientData, entry: FAKE_ENTRY });
      try {
        expect(await raw(server.url, `/client-bundle?addons=${addons}`, { "x-preview-token": server.token })).toEqual(forbidden);
      } finally {
        await server.close();
      }
    },
  );

  it("requires the per-run token", async () => {
    const server = await startPreviewServer({ addonsRoot, clientData, entry: FAKE_ENTRY });
    try {
      for (const path of ["/client-tocs", "/client-bundle?addons=blizzard_one"]) {
        expect(await raw(server.url, path)).toEqual(forbidden);
        expect(await raw(server.url, path, { "x-preview-token": "0".repeat(64) })).toEqual(forbidden);
      }
    } finally {
      await server.close();
    }
  });

  it("lists only the top level of each client addon folder for the TOCs", async () => {
    const otherData = join(workDir, "locked-nested");
    const locked = join(otherData, "Interface", "addons", "blizzard_three", "locked");
    await write(join(otherData, "Interface", "addons", "blizzard_three", "blizzard_three.toc"), "Three.lua\n");
    await write(join(locked, "deep.lua"), "Deep = true\n");
    await chmod(locked, 0o000);
    const server = await startPreviewServer({ addonsRoot, clientData: otherData, entry: FAKE_ENTRY });
    try {
      expect(await raw(server.url, "/client-tocs", { "x-preview-token": server.token })).toEqual({
        status: 200,
        body: JSON.stringify({ "__client__/blizzard_three/blizzard_three.toc": "Three.lua\n" }),
      });
    } finally {
      await chmod(locked, 0o755);
      await server.close();
    }
  });

  it("answers with the failure when a client addon file cannot be read, and reads it again on the next request", async () => {
    const otherData = join(workDir, "unreadable");
    const file = join(otherData, "Interface", "addons", "blizzard_four", "four.lua");
    await write(join(otherData, "Interface", "addons", "blizzard_four", "blizzard_four.toc"), "Four.lua\n");
    await write(file, "Four = true\n");
    await chmod(file, 0o000);
    const server = await startPreviewServer({ addonsRoot, clientData: otherData, entry: FAKE_ENTRY });
    const auth = { "x-preview-token": server.token };
    try {
      const failed = await raw(server.url, "/client-bundle?addons=blizzard_four", auth);
      expect(failed.status).toBe(502);
      expect(failed.body).toMatch(/^client code unavailable: .*EACCES/);
      await chmod(file, 0o644);
      const read = await raw(server.url, "/client-bundle?addons=blizzard_four", auth);
      expect(read.status).toBe(200);
      expect(JSON.parse(read.body)).toMatchObject({ "__client__/blizzard_four/four.lua": "Four = true\n" });
    } finally {
      await chmod(file, 0o644);
      await server.close();
    }
  });

  it("answers not found when the client data holds no addons, and with the failure when they cannot be read", async () => {
    const empty = join(workDir, "no-addons");
    const broken = join(workDir, "addons-not-a-directory");
    await mkdir(empty, { recursive: true });
    await write(join(broken, "Interface", "addons"), "not a directory");
    for (const [data, expected] of [
      [empty, { status: 404, body: "not found" }],
      [broken, { status: 502, body: expect.stringMatching(/^client code unavailable: .*ENOTDIR/) }],
    ] as const) {
      const server = await startPreviewServer({ addonsRoot, clientData: data, entry: FAKE_ENTRY });
      try {
        expect(await raw(server.url, "/client-tocs", { "x-preview-token": server.token })).toEqual(expected);
        expect(await raw(server.url, "/client-bundle?addons=blizzard_one", { "x-preview-token": server.token })).toEqual(expected);
      } finally {
        await server.close();
      }
    }
  });

  it("answers not found when no client data was given", async () => {
    const server = await startPreviewServer({ addonsRoot, entry: FAKE_ENTRY });
    try {
      expect(await raw(server.url, "/client-tocs", { "x-preview-token": server.token })).toEqual({ status: 404, body: "not found" });
      expect(await raw(server.url, "/client-bundle?addons=blizzard_one", { "x-preview-token": server.token })).toEqual({ status: 404, body: "not found" });
    } finally {
      await server.close();
    }
  });
});

describe("preview command with client data", () => {
  it("loads the client's addons before the addon, reports their errors apart and leaves the exit code to the addon", async () => {
    const code = join(workDir, "withRoot", "Interface", "addons");
    await write(join(code, "blizzard_framexml", "blizzard_framexml.toc"), "## Dependencies: Blizzard_Base\nFrameXML.lua\n");
    await write(join(code, "blizzard_framexml", "framexml.lua"), "error('client broke')\n");
    await write(join(code, "blizzard_base", "blizzard_base.toc"), "Base.lua\n");
    await write(join(code, "blizzard_base", "base.lua"), "ClientBaseLoaded = true\n");
    const addonDir = join(addonsRoot, "WithClient");
    await write(join(addonDir, "WithClient.toc"), "## Interface: 16001\nCore.lua\n");
    await write(
      join(addonDir, "Core.lua"),
      ['local frame = CreateFrame("Frame", ClientBaseLoaded and "SawClient" or "NoClient", UIParent)', "frame:SetSize(10, 10)", 'frame:SetPoint("CENTER")', ""].join("\n"),
    );
    const result = await runPreviewCommand({ addonDir, out: join(workDir, "client.png"), clientData: join(workDir, "withRoot") });
    expect(result.exitCode).toBe(0);
    expect(result.report.errors).toEqual([]);
    expect(result.report.client?.addons).toEqual(["Blizzard_Base", "Blizzard_FrameXML"]);
    const lines = result.text.split("\n");
    expect(lines).toContain("Client code (2 addons, 1 error, 0 not modelled):");
    expect(lines.some((line) => line.trim().startsWith("SawClient Frame"))).toBe(true);
  }, 120_000);
});

describe("dependency folders", () => {
  let root = "";

  beforeAll(async () => {
    root = join(workDir, "DepAddOns");
    await write(join(root, "Main", "Main.toc"), "## Dependencies: libone\n## OptionalDeps: LibTwo [AllowLoadGameType classic], Absent\nCore.lua\n");
    await write(join(root, "Main", "Main_Vanilla.toc"), "## OptionalDeps: LibFlavor, Pictures, Notes, LibSuffixed\n");
    await write(join(root, "LibOne", "LibOne.toc"), "## Dep: LibThree\n");
    await write(join(root, "LibOne", "LibOne.lua"), "One = 1\n");
    await write(join(root, "LibTwo", "LibTwo.toc"), "\n");
    await write(join(root, "LibThree", "LibThree.toc"), "## RequiredDeps: LibOne, LibLinked\n");
    await write(join(root, "LibFlavor", "LibFlavor.toc"), "\n");
    await write(join(root, "Unrelated", "Unrelated.toc"), "\n");
    await write(join(root, "Pictures", "photo.png"), "private photo");
    await write(join(root, "Notes", "Other.toc"), "\n");
    await write(join(root, "Notes", "notes.txt"), "private notes");
    await mkdir(join(root, "Notes", "Notes.toc"));
    await write(join(root, "LibSuffixed", "libsuffixed_mainline.TOC"), "\n");
    await write(join(workDir, "linked", "LibLinked.toc"), "\n");
    await symlink(join(workDir, "linked"), join(root, "LibLinked"));
  });

  it("serves the folders named in the scoped addon's dependency chain, looked up without regard to case, and nothing else beside it", async () => {
    const server = await startPreviewServer({ addonsRoot: root, scope: "Main", entry: FAKE_ENTRY });
    const auth = { "x-preview-token": server.token };
    try {
      expect(await raw(server.url, "/addons-list?prefix=libone/", auth)).toEqual({ status: 200, body: JSON.stringify(["LibOne/LibOne.lua", "LibOne/LibOne.toc"]) });
      expect(await raw(server.url, "/addons/LIBONE/LibOne.lua", auth)).toEqual({ status: 200, body: "One = 1\n" });
      for (const folder of ["LibTwo", "LibThree", "LibFlavor"]) expect((await raw(server.url, `/addons/${folder}/${folder}.toc`, auth)).status).toBe(200);
      expect(await raw(server.url, "/addons/Unrelated/Unrelated.toc", auth)).toEqual(forbidden);
      expect(await raw(server.url, "/addons-list?prefix=Unrelated/", auth)).toEqual(forbidden);
      expect(await raw(server.url, "/addons/LibLinked/LibLinked.toc", auth)).toEqual(forbidden);
      expect(await raw(server.url, "/addons-list?prefix=Absent/", auth)).toEqual({ status: 200, body: "[]" });
    } finally {
      await server.close();
    }
  });

  it("serves a named sibling only when it holds a TOC the game would load for its folder", async () => {
    const server = await startPreviewServer({ addonsRoot: root, scope: "Main", entry: FAKE_ENTRY });
    const auth = { "x-preview-token": server.token };
    try {
      for (const path of ["/addons/Pictures/photo.png", "/addons-list?prefix=Pictures/", "/addons-list?prefix=Pictures", "/addons/Notes/notes.txt", "/addons/Notes/Other.toc", "/addons-list?prefix=Notes/"]) {
        expect(await raw(server.url, path, auth)).toEqual(forbidden);
      }
      expect(await raw(server.url, "/addons-list?prefix=LibSuffixed/", auth)).toEqual({ status: 200, body: JSON.stringify(["LibSuffixed/libsuffixed_mainline.TOC"]) });
    } finally {
      await server.close();
    }
  });

  it("runs a dependency before the addon in the preview command", async () => {
    await write(join(root, "LibOne", "LibOne.lua"), 'LibOneFrameName = "FromLibOne"\n');
    await write(join(root, "Main", "Core.lua"), ['local frame = CreateFrame("Frame", LibOneFrameName, UIParent)', "frame:SetSize(10, 10)", 'frame:SetPoint("CENTER")', ""].join("\n"));
    await write(join(root, "LibOne", "LibOne.toc"), "## Dep: LibThree\nLibOne.lua\n");
    const failed = await runPreviewCommand({ addonDir: join(root, "Main"), out: join(workDir, "deps.png") });
    expect(failed.report.errors.map((error) => error.message)).toEqual([
      "LibThree was not loaded: its dependency LibLinked is missing",
      "LibOne was not loaded: its dependency LibThree was not loaded",
      "Main was not loaded: its dependency libone was not loaded",
    ]);
    expect(failed.exitCode).toBe(1);
    await write(join(root, "LibThree", "LibThree.toc"), "## RequiredDeps: LibOne\n");
    const loaded = await runPreviewCommand({ addonDir: join(root, "Main"), out: join(workDir, "deps.png") });
    expect(loaded.report.errors).toEqual([]);
    expect(loaded.text.split("\n").some((line) => line.trim().startsWith("FromLibOne Frame"))).toBe(true);
  }, 120_000);
});
