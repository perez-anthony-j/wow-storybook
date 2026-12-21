import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { parseXml, readUi, TemplateRegistry, XmlSyntaxError, type FrameDefinition, type UiDocument } from "../src/xml/index.ts";

const CLIENT_DATA = join(import.meta.dirname, "../../../client-data");

function tally(counts: Map<string, number>, key: string): void {
  counts.set(key, (counts.get(key) ?? 0) + 1);
}

function sorted(counts: ReadonlyMap<string, number>): string {
  return [...counts]
    .sort(([a, countA], [b, countB]) => countB - countA || a.localeCompare(b))
    .map(([key, count]) => `${key} ${count}`)
    .join("\n");
}

describe.skipIf(!existsSync(CLIENT_DATA))("client data XML", () => {
  it("parses and reads every client XML file", { timeout: 120_000 }, async () => {
    const entries = await readdir(CLIENT_DATA, { recursive: true, withFileTypes: true });
    const paths = entries.filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".xml")).map((entry) => join(entry.parentPath, entry.name));
    const failures: string[] = [];
    const problems: string[] = [];
    const documents: UiDocument[] = [];
    const otherRoots = new Map<string, number>();
    const elements = new Map<string, number>();
    const attributes = new Map<string, number>();
    for (const path of paths) {
      const file = relative(CLIENT_DATA, path);
      let document;
      try {
        document = parseXml(file, await readFile(path, "utf8"));
      } catch (error) {
        if (!(error instanceof XmlSyntaxError)) throw error;
        failures.push(error.message);
        continue;
      }
      if (document.root.name !== "Ui") {
        tally(otherRoots, document.root.name);
        continue;
      }
      const result = readUi(document);
      documents.push(result.ui);
      problems.push(...result.problems.map((problem) => problem.message));
      for (const { element, attribute } of result.unrecognised) {
        if (attribute === null) tally(elements, element);
        else tally(attributes, `${element}@${attribute}`);
      }
    }

    const registry = new TemplateRegistry();
    const frames: FrameDefinition[] = [];
    for (const { entries: uiEntries } of documents) {
      for (const entry of uiEntries) {
        if (entry.kind !== "frame" && entry.kind !== "texture" && entry.kind !== "fontString" && entry.kind !== "animationGroup") continue;
        const { name } = entry;
        const template = entry.virtual || (entry.kind === "frame" && entry.intrinsic);
        if (template && name !== null) registry.register({ ...entry, name });
        else if (entry.kind === "frame") frames.push(entry);
      }
    }
    const resolutionProblems = new Map<string, number>();
    for (const frame of frames) {
      for (const problem of registry.resolveFrame(frame).problems) tally(resolutionProblems, problem.message.replace(/^[^:]+:\d+: /, "").replace(/ for <.*$/, ""));
    }

    console.log(
      [
        `files: ${paths.length}, <Ui> files: ${documents.length}, other roots: ${sorted(otherRoots).replaceAll("\n", ", ")}`,
        `parse failures: ${failures.length}, reader problems: ${problems.length}`,
        `non-virtual top-level frames resolved: ${frames.length}, resolution problems: ${[...resolutionProblems.values()].reduce((sum, count) => sum + count, 0)}`,
        `unrecognised elements:\n${sorted(elements)}`,
        `unrecognised attributes:\n${sorted(attributes)}`,
        `resolution problems:\n${sorted(resolutionProblems)}`,
      ].join("\n\n"),
    );
    expect(failures).toEqual([]);
    expect(problems).toEqual([]);
  });
});
