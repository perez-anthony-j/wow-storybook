import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startPreviewServer } from "../src/server.ts";

const FAKE_ENTRY = fileURLToPath(new URL("./fixtures/fakeEntry.ts", import.meta.url));
const IMAGE = Buffer.from([0x00, 0x00, 0x02, 0xff, 0xfe, 0x80, 0x81, 0xc3, 0x28, 0x0d, 0x0a]);

interface Raw {
  status: number;
  body: Buffer;
}

const raw = (url: string, path: string, headers: Record<string, string> = {}): Promise<Raw> =>
  new Promise((done, fail) => {
    const { hostname, port } = new URL(url);
    const req = request({ hostname, port, path, headers: { host: `${hostname}:${port}`, ...headers } }, (response) => {
      const chunks: Buffer[] = [];
      response.on("data", (chunk: Buffer) => chunks.push(chunk));
      response.on("end", () => done({ status: response.statusCode ?? 0, body: Buffer.concat(chunks) }));
    });
    req.on("error", fail);
    req.end();
  });

let workDir = "";
let addonsRoot = "";

beforeAll(async () => {
  workDir = await mkdtemp(join(tmpdir(), "wow-storybook-textures-"));
  addonsRoot = join(workDir, "AddOns");
  await mkdir(join(addonsRoot, "Fixture", "Media"), { recursive: true });
  await writeFile(join(addonsRoot, "Fixture", "Media", "art.tga"), IMAGE);
});

afterAll(async () => {
  await rm(workDir, { recursive: true, force: true });
});

describe("addon file route", () => {
  it("serves an addon's image files byte for byte to requests carrying the token", async () => {
    const server = await startPreviewServer({ addonsRoot, entry: FAKE_ENTRY, scope: "Fixture" });
    try {
      const served = await raw(server.url, "/addons/fixture/Media/art.tga", { "x-preview-token": server.token });
      expect(served.status).toBe(200);
      expect(served.body).toEqual(IMAGE);
      expect((await raw(server.url, "/addons/Fixture/Media/art.tga")).status).toBe(403);
    } finally {
      await server.close();
    }
  });
});
