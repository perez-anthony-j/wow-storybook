import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { newestClientData } from "../src/clientData.ts";

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "client-data-"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function build(name: string, buildNumber: number): Promise<void> {
  await mkdir(join(root, name));
  await writeFile(join(root, name, "manifest.json"), JSON.stringify({ buildNumber }));
}

describe("newestClientData", () => {
  it("returns the directory with the highest build number", async () => {
    await build("wowf-1.60.1.71542", 71542);
    await build("wowf-1.60.2.80000", 80000);
    await build("wowf-1.59.0.9999", 9999);
    expect(await newestClientData(root)).toBe(join(root, "wowf-1.60.2.80000"));
  });

  it("ignores directories without a manifest", async () => {
    await mkdir(join(root, ".cache"));
    await build("wowf-1.60.1.71542", 71542);
    expect(await newestClientData(root)).toBe(join(root, "wowf-1.60.1.71542"));
  });

  it("returns null when nothing was extracted", async () => {
    expect(await newestClientData(root)).toBeNull();
    expect(await newestClientData(join(root, "absent"))).toBeNull();
  });
});
