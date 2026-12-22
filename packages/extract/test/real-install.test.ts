import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { InstallTextures, extractClientData, readManifest } from "../src/index.ts";

const installDir = process.env["WOW_INSTALL_DIR"];
const product = process.env["WOW_PRODUCT"] ?? "wowf";

describe.skipIf(installDir === undefined)(
  "real install extraction (skipped: WOW_INSTALL_DIR is not set)",
  () => {
    it("extracts interface code, fonts, api names and one texture", { timeout: 900_000 }, async () => {
      const outDir = process.env["WOW_EXTRACT_OUT"] ?? (await mkdtemp(join(tmpdir(), "extract-real-")));
      const manifest = await extractClientData({ installDir: installDir ?? "", product, outDir });
      const dir = join(outDir, `${product}-${manifest.build}`);
      expect(await readManifest(dir)).toEqual(manifest);
      expect(manifest.counts.interfaceFiles).toBeGreaterThan(1000);
      expect(manifest.counts.fonts).toBeGreaterThan(0);
      expect(manifest.counts.apiFunctions + manifest.counts.apiNamespaceMembers).toBeGreaterThan(0);
      const api = JSON.parse(await readFile(join(dir, "api-names.json"), "utf8"));
      expect(Object.keys(api.namespaces).some((name) => name.startsWith("C_"))).toBe(true);
      const index: Record<string, number> = JSON.parse(await readFile(join(dir, "texture-index.json"), "utf8"));
      const textures = new InstallTextures(installDir ?? "", dir);
      const png = await textures.png(index["interface/icons/inv_misc_questionmark.blp"] ?? 0);
      await textures.close();
      expect(png.subarray(1, 4).toString()).toBe("PNG");
      if (process.env["WOW_EXTRACT_OUT"] === undefined) {
        await rm(outDir, { recursive: true, force: true });
      }
    });
  },
);
