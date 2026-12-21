import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { API_DOCS_FILE, ATLASES_FILE, GLOBAL_STRINGS_FILE, UI_COLORS_FILE } from "@wow-storybook/contracts";
import { dirname, join } from "node:path";
import { parseApiDocs } from "./api-docs.ts";
import { parseApiDocumentation } from "./api-names.ts";
import { UI_TEXTURE_ATLAS_FILE_ID, UI_TEXTURE_ATLAS_MEMBER_FILE_ID, parseAtlases } from "./atlases.ts";
import { replaceDirectory } from "./atomic.ts";
import { parseBuildInfo } from "./build-info.ts";
import { ArchiveReader, READER_NAME } from "./casc.ts";
import { ClientTableUnavailableError, InstallNotFoundError, ProductNotFoundError } from "./errors.ts";
import { GLOBAL_STRINGS_FILE_ID, parseGlobalStrings } from "./global-strings.ts";
import { ensureListfile, isFont, isInterfaceCode, isTexture, parseListfile } from "./listfile.ts";
import { hashFileList, writeManifest, type Manifest } from "./manifest.ts";
import { TEXTURE_INDEX_FILE } from "./texture.ts";
import { GLOBAL_COLOR_FILE_ID, parseUiColors } from "./ui-colors.ts";

export interface ExtractOptions {
  installDir: string;
  product: string;
  outDir: string;
  onProgress?: (event: ProgressEvent) => void;
}

export interface ProgressEvent {
  phase: "listfile" | "open" | "scan" | "interface" | "fonts" | "finish";
  message: string;
  done?: number;
  total?: number;
}

export const API_NAMES_FILE = "api-names.json";

const API_DOC_SOURCE = /^interface\/addons\/blizzard_apidocumentation(generated)?\/.+\.lua$/;
const API_DOC_TABLES = /^interface\/addons\/blizzard_apidocumentationgenerated\/.+\.lua$/;

export function interfaceVersionFromBuild(build: string): number {
  const [major = 0, minor = 0, patch = 0] = build.split(".").map(Number);
  return major * 10000 + minor * 100 + patch;
}

function onDiskPath(gamePath: string): string {
  const slash = gamePath.indexOf("/");
  const root = gamePath.slice(0, slash);
  return `${root.charAt(0).toUpperCase()}${root.slice(1)}${gamePath.slice(slash)}`;
}

async function writeInto(root: string, relative: string, data: Buffer | string): Promise<void> {
  const file = join(root, relative);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, data);
}

export async function extractClientData(options: ExtractOptions): Promise<Manifest> {
  const { installDir, product, outDir } = options;
  const progress = options.onProgress ?? (() => undefined);

  const buildInfo = await readFile(join(installDir, ".build.info"), "utf8").catch(() => {
    throw new InstallNotFoundError(installDir);
  });
  const entries = parseBuildInfo(buildInfo);
  const entry = entries.find((candidate) => candidate.product === product);
  if (entry === undefined) {
    throw new ProductNotFoundError(product, [...new Set(entries.map((candidate) => candidate.product))]);
  }

  const listfilePath = join(outDir, ".cache", "community-listfile.csv");
  await ensureListfile(listfilePath, () =>
    progress({
      phase: "listfile",
      message: "Downloading the community listfile from github.com/wowdev/wow-listfile (network)",
    }),
  );
  progress({ phase: "listfile", message: "Reading the listfile" });
  const names = parseListfile(await readFile(listfilePath, "utf8"));

  progress({ phase: "open", message: `Opening the ${product} game archives` });
  const reader = await ArchiveReader.open(installDir, product);
  const target = join(outDir, `${product}-${entry.version}`);
  const staged = `${target}.tmp-${process.pid}`;
  await rm(staged, { recursive: true, force: true });

  try {
    progress({ phase: "scan", message: "Scanning the archive index" });
    const code = new Map<number, string>();
    const fonts = new Map<number, string>();
    const textureIndex: Record<string, number> = {};
    for (const { fileDataId, available } of reader.entries()) {
      const name = names.get(fileDataId);
      if (name === undefined || !available) {
        continue;
      }
      if (isInterfaceCode(name)) {
        code.set(fileDataId, name);
      } else if (isFont(name)) {
        fonts.set(fileDataId, name);
      } else if (isTexture(name)) {
        textureIndex[name] = fileDataId;
      }
    }

    const written: string[] = [];
    const apiSources: string[] = [];
    const apiDocTables: string[] = [];
    let totalBytes = 0;
    let unreadable = 0;

    const copy = async (phase: "interface" | "fonts", group: Map<number, string>) => {
      let done = 0;
      for (const [fileDataId, name] of group) {
        const data = reader.read(fileDataId);
        if (data === null) {
          unreadable += 1;
        } else {
          const relative = onDiskPath(name);
          await writeInto(staged, relative, data);
          written.push(relative);
          totalBytes += data.length;
          if (API_DOC_SOURCE.test(name)) {
            apiSources.push(data.toString("utf8"));
          }
          if (API_DOC_TABLES.test(name)) {
            apiDocTables.push(data.toString("utf8"));
          }
        }
        done += 1;
        if (done % 250 === 0 || done === group.size) {
          progress({ phase, message: `Extracting ${phase}`, done, total: group.size });
        }
      }
    };
    await copy("interface", code);
    await copy("fonts", fonts);

    const api = parseApiDocumentation(apiSources);
    await writeInto(staged, API_NAMES_FILE, `${JSON.stringify(api, null, 2)}\n`);
    const apiDocs = parseApiDocs(apiDocTables);
    await writeInto(staged, API_DOCS_FILE, JSON.stringify(apiDocs.docs));
    const globalStringsData = reader.read(GLOBAL_STRINGS_FILE_ID);
    if (globalStringsData === null) {
      throw new ClientTableUnavailableError("GlobalStrings.db2", GLOBAL_STRINGS_FILE_ID);
    }
    const globalStrings = parseGlobalStrings(globalStringsData);
    await writeInto(staged, GLOBAL_STRINGS_FILE, JSON.stringify(globalStrings));
    const uiColorsData = reader.read(GLOBAL_COLOR_FILE_ID);
    if (uiColorsData === null) {
      throw new ClientTableUnavailableError("GlobalColor.db2", GLOBAL_COLOR_FILE_ID);
    }
    const uiColors = parseUiColors(uiColorsData);
    await writeInto(staged, UI_COLORS_FILE, JSON.stringify(uiColors));
    const atlasData = reader.read(UI_TEXTURE_ATLAS_FILE_ID);
    if (atlasData === null) {
      throw new ClientTableUnavailableError("UiTextureAtlas.db2", UI_TEXTURE_ATLAS_FILE_ID);
    }
    const memberData = reader.read(UI_TEXTURE_ATLAS_MEMBER_FILE_ID);
    if (memberData === null) {
      throw new ClientTableUnavailableError("UiTextureAtlasMember.db2", UI_TEXTURE_ATLAS_MEMBER_FILE_ID);
    }
    const atlases = parseAtlases(atlasData, memberData);
    await writeInto(staged, ATLASES_FILE, JSON.stringify(atlases));
    await writeInto(staged, TEXTURE_INDEX_FILE, JSON.stringify(textureIndex));

    const manifest: Manifest = {
      schema: 1,
      product,
      build: entry.version,
      buildNumber: reader.buildNumber(),
      interfaceVersion: interfaceVersionFromBuild(entry.version),
      extractedAt: new Date().toISOString(),
      reader: READER_NAME,
      installDir,
      counts: {
        interfaceFiles: [...written].filter((path) => path.startsWith("Interface/")).length,
        fonts: [...written].filter((path) => path.startsWith("Fonts/")).length,
        textureIndex: Object.keys(textureIndex).length,
        apiFunctions: api.functions.length,
        apiNamespaceMembers: Object.values(api.namespaces).reduce((sum, ns) => sum + ns.functions.length, 0),
        apiEvents: api.events.length,
        apiDocFunctions: apiDocs.docs.functions.length,
        apiDocEnums: Object.keys(apiDocs.docs.enums).length,
        apiDocConstants: Object.keys(apiDocs.docs.constants).length,
        apiDocUnparsed: apiDocs.unparsed,
        globalStrings: Object.keys(globalStrings).length,
        uiColors: uiColors.length,
        atlases: Object.keys(atlases).length,
        unreadable,
      },
      totalBytes,
      fileListHash: hashFileList(written),
    };
    await writeManifest(staged, manifest);
    await replaceDirectory(staged, target);
    progress({ phase: "finish", message: `Wrote ${target}` });
    return manifest;
  } catch (cause) {
    await rm(staged, { recursive: true, force: true });
    throw cause;
  } finally {
    reader.close();
  }
}

