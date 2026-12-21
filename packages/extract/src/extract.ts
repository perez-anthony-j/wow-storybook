import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { parseApiDocumentation } from "./api-names.ts";
import { replaceDirectory } from "./atomic.ts";
import { parseBuildInfo } from "./build-info.ts";
import { ArchiveReader, READER_NAME } from "./casc.ts";
import { InstallNotFoundError, ProductNotFoundError } from "./errors.ts";
import { ensureListfile, isFont, isInterfaceCode, isTexture, parseListfile } from "./listfile.ts";
import { hashFileList, writeManifest, type Manifest } from "./manifest.ts";
import { TEXTURE_INDEX_FILE } from "./texture.ts";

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

