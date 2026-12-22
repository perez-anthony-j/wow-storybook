import { existsSync, readdirSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { ApiDocsSchema, CLIENT_ADDONS_DIRECTORY, type AddonFiles } from "@wow-storybook/contracts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clientLoadOrder, createLuaRuntime, fakeTextMeasurer, startPreview, type WowLuaRuntime } from "../src/index.ts";

const CLIENT_DATA = join(import.meta.dirname, "../../../client-data");
const BUILD = (existsSync(CLIENT_DATA) ? readdirSync(CLIENT_DATA) : []).map((name) => join(CLIENT_DATA, name)).find((path) => existsSync(join(path, "Interface", "addons"))) ?? "";
const FAKES = join(import.meta.dirname, "../../fakes/lua");

async function clientFiles(build: string, extra: Record<string, string>): Promise<AddonFiles> {
  const code = join(build, "Interface", "addons");
  const entries = await readdir(code, { recursive: true, withFileTypes: true });
  const paths = new Map(
    entries.filter((entry) => entry.isFile()).map((entry) => {
      const path = join(entry.parentPath, entry.name);
      return [`${CLIENT_ADDONS_DIRECTORY}/${relative(code, path)}`, path];
    }),
  );
  for (const name of await readdir(FAKES)) paths.set(`__fakes__/${name}`, join(FAKES, name));
  return {
    readText: async (path) => {
      const stored = paths.get(path);
      return extra[path] ?? (stored === undefined ? null : readFile(stored, "utf8"));
    },
    list: async (prefix) => [...Object.keys(extra), ...paths.keys()].filter((path) => path.startsWith(prefix)),
  };
}

describe.skipIf(BUILD === "")("client code from client data", () => {
  let lua: WowLuaRuntime;

  beforeEach(async () => {
    lua = await createLuaRuntime();
  });

  afterEach(() => {
    lua.close();
  });

  it("orders the client addons the preview loads without a missing dependency or file", async () => {
    const order = await clientLoadOrder(await clientFiles(BUILD, {}));
    const names = order.addons.map((addon) => addon.name);
    expect(names).toEqual(expect.arrayContaining(["Blizzard_SharedXML", "Blizzard_SharedXMLBase", "Blizzard_FrameXML", "Blizzard_UIPanelTemplates", "Blizzard_GameTooltip"]));
    expect(order.problems).toEqual([]);
    const missing = order.addons.flatMap((addon) => addon.toc.files.filter((file) => addon.directory.resolve(file) === null).map((file) => `${addon.directory.addon}/${file}`));
    expect(missing).toEqual([]);
  });

  it("lets an addon create frames from stock templates without errors of its own", { timeout: 120_000 }, async () => {
    const files = await clientFiles(BUILD, {
      "Probe/Probe.toc": "## Interface: 16001\nProbe.lua",
      "Probe/Probe.lua": [
        "local button = CreateFrame('Button', 'ProbeButton', UIParent, 'UIPanelButtonTemplate')",
        "button:SetSize(120, 22)",
        "button:SetPoint('CENTER')",
        "local edit = CreateFrame('EditBox', 'ProbeEdit', UIParent, 'InputBoxTemplate')",
        "edit:SetSize(120, 22)",
        "edit:SetPoint('TOP', button, 'BOTTOM', 0, -10)",
        "print('probe done')",
      ].join("\n"),
    });
    const apiDocsPath = join(BUILD, "api-docs.json");
    const apiDocs = existsSync(apiDocsPath) ? ApiDocsSchema.parse(JSON.parse(await readFile(apiDocsPath, "utf8"))) : undefined;
    const session = await startPreview({ lua, files, measurer: fakeTextMeasurer, addon: "Probe", story: null, ...(apiDocs === undefined ? {} : { apiDocs }) });
    const result = session.result();
    expect(session.printed).toContain("probe done");
    expect(result.errors).toEqual([]);
    expect(result.client?.addons).toContain("Blizzard_SharedXML");
    expect(result.snapshot.nodes.find((node) => node.name === "ProbeButton")?.rect).toEqual({ left: 622.665, bottom: 373, width: 120, height: 22 });
  });
});
