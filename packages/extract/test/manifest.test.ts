import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ManifestNotFoundError } from "../src/errors.ts";
import { hashFileList, readManifest, writeManifest, type Manifest } from "../src/manifest.ts";

const MANIFEST: Manifest = {
  schema: 1,
  product: "wowf",
  build: "1.60.1.71542",
  buildNumber: 71542,
  interfaceVersion: 16001,
  extractedAt: "2026-12-20T00:00:00.000Z",
  reader: "@jamiephan/casclib",
  installDir: "/games/wow",
  counts: {
    interfaceFiles: 2,
    fonts: 1,
    textureIndex: 3,
    apiFunctions: 4,
    apiNamespaceMembers: 5,
    apiEvents: 6,
    apiDocFunctions: 7,
    apiDocEnums: 8,
    apiDocConstants: 9,
    apiDocUnparsed: 0,
    globalStrings: 10,
    uiColors: 11,
    atlases: 12,
    unreadable: 0,
  },
  totalBytes: 1234,
  fileListHash: hashFileList(["b", "a"]),
};

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "extract-manifest-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("manifest", () => {
  it("round-trips through disk", async () => {
    await writeManifest(dir, MANIFEST);
    expect(await readManifest(dir)).toEqual(MANIFEST);
  });

  it("fails with a typed error when the manifest is missing", async () => {
    await expect(readManifest(dir)).rejects.toBeInstanceOf(ManifestNotFoundError);
  });

  it("hashes the file list independent of order", () => {
    expect(hashFileList(["b", "a"])).toBe(hashFileList(["a", "b"]));
    expect(hashFileList(["a"])).not.toBe(hashFileList(["a", "b"]));
  });
});
