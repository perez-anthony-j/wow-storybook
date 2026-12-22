import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ManifestNotFoundError } from "./errors.ts";

export const MANIFEST_FILE = "manifest.json";

export interface Manifest {
  schema: 1;
  product: string;
  build: string;
  buildNumber: number;
  interfaceVersion: number;
  extractedAt: string;
  reader: string;
  installDir: string;
  counts: {
    interfaceFiles: number;
    fonts: number;
    textureIndex: number;
    apiFunctions: number;
    apiNamespaceMembers: number;
    apiEvents: number;
    apiDocFunctions: number;
    apiDocEnums: number;
    apiDocConstants: number;
    apiDocUnparsed: number;
    globalStrings: number;
    uiColors: number;
    atlases: number;
    unreadable: number;
  };
  totalBytes: number;
  fileListHash: string;
}

export function hashFileList(paths: readonly string[]): string {
  return createHash("sha256")
    .update([...paths].sort().join("\n"))
    .digest("hex");
}

export async function writeManifest(dir: string, manifest: Manifest): Promise<void> {
  await writeFile(join(dir, MANIFEST_FILE), `${JSON.stringify(manifest, null, 2)}\n`);
}

export async function readManifest(dir: string): Promise<Manifest> {
  const text = await readFile(join(dir, MANIFEST_FILE), "utf8").catch((cause: unknown) => {
    if (cause instanceof Error && "code" in cause && cause.code === "ENOENT") {
      throw new ManifestNotFoundError(dir);
    }
    throw cause;
  });
  return JSON.parse(text);
}
