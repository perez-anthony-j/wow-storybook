import { access, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startPreviewServer, type PreviewServer, type TextureSource } from "../src/server.ts";

const FAKE_ENTRY = fileURLToPath(new URL("./fixtures/fakeEntry.ts", import.meta.url));
const CACHED = Buffer.from("cached png");

interface Raw {
  status: number;
  type: string | undefined;
  body: Buffer;
}

const raw = (url: string, path: string, headers: Record<string, string> = {}): Promise<Raw> =>
  new Promise((done, fail) => {
    const { hostname, port } = new URL(url);
    const req = request({ hostname, port, path, headers: { host: `${hostname}:${port}`, ...headers } }, (response) => {
      const chunks: Buffer[] = [];
      response.on("data", (chunk: Buffer) => chunks.push(chunk));
      response.on("end", () => done({ status: response.statusCode ?? 0, type: response.headers["content-type"], body: Buffer.concat(chunks) }));
    });
    req.on("error", fail);
    req.end();
  });

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

class FakeSource implements TextureSource {
  readonly asked: number[] = [];
  failure: Error | null = null;
  closed = false;

  async png(fileDataId: number): Promise<Uint8Array> {
    this.asked.push(fileDataId);
    await new Promise((done) => setTimeout(done, 20));
    if (this.failure !== null) throw this.failure;
    return Buffer.from(`png of ${fileDataId}`);
  }

  async close(): Promise<void> {
    this.closed = true;
  }
}

let workDir = "";
let addonsRoot = "";
let clientData = "";
let outside = "";

beforeAll(async () => {
  workDir = await mkdtemp(join(tmpdir(), "wow-storybook-client-textures-"));
  addonsRoot = join(workDir, "AddOns");
  outside = join(workDir, "outside");
  await mkdir(join(addonsRoot, "Fixture"), { recursive: true });
  await mkdir(outside, { recursive: true });
  await writeFile(join(outside, "secret.png"), "secret");
});

afterAll(async () => {
  await rm(workDir, { recursive: true, force: true });
});

beforeEach(async () => {
  clientData = await mkdtemp(join(workDir, "client-"));
  await mkdir(join(clientData, "textures", "interface", "buttons"), { recursive: true });
  await writeFile(join(clientData, "textures", "interface", "buttons", "ui-panel-button-up.png"), CACHED);
  await symlink(outside, join(clientData, "textures", "interface", "escape"));
  await writeFile(
    join(clientData, "texture-index.json"),
    JSON.stringify({
      "interface/buttons/ui-panel-button-up.blp": 11,
      "interface/icons/inv_misc_questionmark.blp": 134400,
      "interface/escape/secret.blp": 33,
      "interface/escape/fresh/new.blp": 34,
      "../escaped.blp": 35,
    }),
  );
});

describe("client texture route", () => {
  let server: PreviewServer;
  let source: FakeSource;
  let auth: Record<string, string>;

  beforeEach(async () => {
    source = new FakeSource();
    server = await startPreviewServer({ addonsRoot, scope: "Fixture", clientData, entry: FAKE_ENTRY, textures: source });
    auth = { "x-preview-token": server.token };
  });

  afterEach(async () => {
    await server.close();
  });

  it("serves a cached texture by game path without regard to case, slashes or extension, without reading the index or the source", async () => {
    await writeFile(join(clientData, "texture-index.json"), "not json");
    for (const path of ["Interface%5CButtons%5CUI-Panel-Button-Up", "interface/buttons/ui-panel-button-up.blp", "INTERFACE/BUTTONS/UI-PANEL-BUTTON-UP.TGA"]) {
      expect(await raw(server.url, `/client-texture?path=${path}`, auth)).toEqual({ status: 200, type: "image/png", body: CACHED });
    }
    expect(source.asked).toEqual([]);
  });

  it("decodes a texture the index lists once, writes it into the cache and serves it, by path and by file data ID", async () => {
    const responses = await Promise.all([
      raw(server.url, "/client-texture?path=Interface%5CIcons%5CINV_Misc_QuestionMark", auth),
      raw(server.url, "/client-texture?id=134400", auth),
      raw(server.url, "/client-texture?path=interface/icons/inv_misc_questionmark.blp", auth),
    ]);
    for (const response of responses) expect(response).toEqual({ status: 200, type: "image/png", body: Buffer.from("png of 134400") });
    expect(source.asked).toEqual([134400]);
    const cached = join(clientData, "textures", "interface", "icons", "inv_misc_questionmark.png");
    expect(await readFile(cached, "utf8")).toBe("png of 134400");
    expect(await raw(server.url, "/client-texture?id=11", auth)).toEqual({ status: 200, type: "image/png", body: CACHED });
    expect(source.asked).toEqual([134400]);
  });

  it("answers not found for a texture the index does not list, without asking the source", async () => {
    for (const path of ["/client-texture?path=interface/icons/absent", "/client-texture?id=999"]) {
      expect((await raw(server.url, path, auth)).status).toBe(404);
    }
    expect(source.asked).toEqual([]);
  });

  it.each([
    ["path=..%2F..%2Foutside%2Fsecret"],
    ["path=interface/../../outside/secret"],
    ["path=%2Fetc%2Fpasswd"],
    ["path=c:%2Fwindows%2Fx"],
    ["path=interface/%00/x"],
    ["path=interface//x"],
    ["path="],
    ["id=-1"],
    ["id=1e3"],
    ["id=99999999999999999999"],
    [""],
  ])("refuses the malformed request %s", async (query) => {
    expect((await raw(server.url, `/client-texture?${query}`, auth)).status).toBe(403);
    expect(source.asked).toEqual([]);
  });

  it("neither serves nor writes through a symlink that leaves the client data, nor a listed path that escapes it", async () => {
    expect((await raw(server.url, "/client-texture?path=interface/escape/secret", auth)).status).toBe(403);
    expect((await raw(server.url, "/client-texture?id=33", auth)).status).toBe(403);
    expect((await raw(server.url, "/client-texture?id=34", auth)).status).toBe(403);
    expect((await raw(server.url, "/client-texture?id=35", auth)).status).toBe(403);
    expect(source.asked).toEqual([]);
    expect(await exists(join(outside, "fresh"))).toBe(false);
    expect(await exists(join(workDir, "escaped.png"))).toBe(false);
  });

  it("requires the per-run token in the header", async () => {
    const path = "/client-texture?path=interface/buttons/ui-panel-button-up";
    expect((await raw(server.url, path)).status).toBe(403);
    expect((await raw(server.url, `${path}&token=${server.token}`)).status).toBe(403);
    expect((await raw(server.url, path, { "x-preview-token": "0".repeat(64) })).status).toBe(403);
  });

  it("reports a source failure, writes nothing and asks again on the next request", async () => {
    source.failure = new Error("install holds another build");
    const failed = await raw(server.url, "/client-texture?id=134400", auth);
    expect(failed.status).toBe(502);
    expect(failed.body.toString()).toContain("install holds another build");
    expect(await exists(join(clientData, "textures", "interface", "icons"))).toBe(false);
    source.failure = null;
    expect((await raw(server.url, "/client-texture?id=134400", auth)).status).toBe(200);
    expect(source.asked).toEqual([134400, 134400]);
  });

  it("reports a texture index that does not map game paths to file data IDs, without asking the source", async () => {
    await writeFile(join(clientData, "texture-index.json"), JSON.stringify({ "interface/icons/inv_misc_questionmark.blp": "134400" }));
    const failed = await raw(server.url, "/client-texture?path=interface/icons/inv_misc_questionmark", auth);
    expect(failed.status).toBe(502);
    expect(failed.body.toString()).toMatch(/^texture unavailable: /);
    expect(source.asked).toEqual([]);
  });

  it("closes the source with the server", async () => {
    await server.close();
    expect(source.closed).toBe(true);
    server = await startPreviewServer({ addonsRoot, scope: "Fixture", entry: FAKE_ENTRY });
  });
});

describe("client texture route without a source", () => {
  it("serves cached textures and answers not found for the rest", async () => {
    const server = await startPreviewServer({ addonsRoot, scope: "Fixture", clientData, entry: FAKE_ENTRY });
    const auth = { "x-preview-token": server.token };
    try {
      expect((await raw(server.url, "/client-texture?id=11", auth)).body).toEqual(CACHED);
      expect((await raw(server.url, "/client-texture?id=134400", auth)).status).toBe(404);
      expect(await exists(join(clientData, "textures", "interface", "icons"))).toBe(false);
    } finally {
      await server.close();
    }
  });

  it("answers not found without client data", async () => {
    const server = await startPreviewServer({ addonsRoot, scope: "Fixture", entry: FAKE_ENTRY });
    try {
      expect((await raw(server.url, "/client-texture?id=11", { "x-preview-token": server.token })).status).toBe(404);
    } finally {
      await server.close();
    }
  });
});
