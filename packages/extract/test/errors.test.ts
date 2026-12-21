import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ClientTableUnavailableError, Db2FormatError } from "../src/errors.ts";
import * as extract from "../src/index.ts";
import { extractClientData, InstallNotFoundError, ProductNotFoundError } from "../src/index.ts";

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "extract-errors-"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("extractClientData errors", () => {
  it("fails with InstallNotFoundError when .build.info is missing", async () => {
    await expect(
      extractClientData({ installDir: join(root, "nowhere"), product: "wowf", outDir: join(root, "out") }),
    ).rejects.toBeInstanceOf(InstallNotFoundError);
  });

  it("names the products that do exist when the product is missing", async () => {
    await writeFile(
      join(root, ".build.info"),
      "Branch!STRING:0|Active!DEC:1|Version!STRING:0|Product!STRING:0\nus|1|1.15.9.71313|wow_classic_era\nus|1|12.1.7.71586|wow\n",
    );
    const failure = await extractClientData({ installDir: root, product: "wowf", outDir: join(root, "out") }).catch(
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(ProductNotFoundError);
    expect((failure as ProductNotFoundError).available).toEqual(["wow_classic_era", "wow"]);
    expect((failure as ProductNotFoundError).message).toContain("wow_classic_era, wow");
  });

  it("exports the client table errors extractClientData throws", () => {
    expect(extract).toMatchObject({ ClientTableUnavailableError, Db2FormatError });
  });
});
