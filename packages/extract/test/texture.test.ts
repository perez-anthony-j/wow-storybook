import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { InstallMismatchError, InstallNotFoundError, InstallTextures, ManifestNotFoundError, ProductNotFoundError } from "../src/index.ts";

const HEADER = "Branch!STRING:0|Active!DEC:1|Version!STRING:0|Product!STRING:0";

let root: string;
let clientData: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "extract-textures-"));
  clientData = join(root, "client");
  await mkdir(clientData);
  await writeFile(join(clientData, "manifest.json"), JSON.stringify({ product: "wowf", build: "1.60.1.71542", buildNumber: 71542 }));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("InstallTextures", () => {
  it("refuses to decode when the install holds a different build of the product", async () => {
    await writeFile(join(root, ".build.info"), `${HEADER}\nus|1|1.60.2.72000|wowf\nus|1|12.1.7.71586|wow\n`);
    const textures = new InstallTextures(root, clientData);
    const failure = await textures.png(136430).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(InstallMismatchError);
    expect(String(failure)).toContain("1.60.2.72000");
    await expect(textures.png(136431)).rejects.toBeInstanceOf(InstallMismatchError);
    await textures.close();
  });

  it("refuses when the install lacks the product or is not an install", async () => {
    await writeFile(join(root, ".build.info"), `${HEADER}\nus|1|12.1.7.71586|wow\n`);
    await expect(new InstallTextures(root, clientData).png(1)).rejects.toBeInstanceOf(ProductNotFoundError);
    await expect(new InstallTextures(join(root, "nowhere"), clientData).png(1)).rejects.toBeInstanceOf(InstallNotFoundError);
    await expect(new InstallTextures(root, join(root, "nowhere")).png(1)).rejects.toBeInstanceOf(ManifestNotFoundError);
  });
});
