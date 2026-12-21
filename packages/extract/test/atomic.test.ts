import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { replaceDirectory } from "../src/atomic.ts";

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "extract-atomic-"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function stage(name: string, file: string, content: string): Promise<string> {
  const dir = join(root, name);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, file), content);
  return dir;
}

describe("replaceDirectory", () => {
  it("moves the staged directory into place when there is no target", async () => {
    const staged = await stage("staged", "a.txt", "one");
    await replaceDirectory(staged, join(root, "target"));
    expect(await readFile(join(root, "target", "a.txt"), "utf8")).toBe("one");
  });

  it("replaces an existing target completely and leaves no leftovers", async () => {
    const target = await stage("target", "old.txt", "old");
    const staged = await stage("staged", "new.txt", "new");
    await replaceDirectory(staged, target);
    expect(await readdir(target)).toEqual(["new.txt"]);
    expect((await readdir(root)).sort()).toEqual(["target"]);
  });
});
