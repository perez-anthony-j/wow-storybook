import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { decodeBlp } from "@wow-storybook/contracts";
import { parseBuildInfo } from "./build-info.ts";
import { ArchiveReader } from "./casc.ts";
import { InstallMismatchError, InstallNotFoundError, ProductNotFoundError, TextureUnavailableError } from "./errors.ts";
import { readManifest } from "./manifest.ts";
import { encodePng } from "./png.ts";

export const TEXTURE_INDEX_FILE = "texture-index.json";

/**
 * Decodes textures from a WoW install to PNG, for exactly the product and
 * build whose manifest is in `clientData`. The manifest is read and the game
 * archives are opened on the first {@link png} call, and the archives stay
 * open until {@link close}; when the install holds another build of the
 * product every call rejects with {@link InstallMismatchError}.
 */
export class InstallTextures {
  private readonly installDir: string;
  private readonly clientData: string;
  private reader: Promise<ArchiveReader> | null = null;

  constructor(installDir: string, clientData: string) {
    this.installDir = installDir;
    this.clientData = clientData;
  }

  /** The texture with this file data ID as PNG bytes. */
  async png(fileDataId: number): Promise<Buffer> {
    this.reader ??= this.open();
    const blp = (await this.reader).read(fileDataId);
    if (blp === null) {
      throw new TextureUnavailableError(String(fileDataId), "the archive could not read it (missing locally or encrypted)");
    }
    const { width, height, rgba } = decodeBlp(blp);
    return encodePng(width, height, rgba);
  }

  async close(): Promise<void> {
    const reader = await this.reader?.catch(() => null);
    reader?.close();
  }

  private async open(): Promise<ArchiveReader> {
    const { product, build, buildNumber } = await readManifest(this.clientData);
    const buildInfo = await readFile(join(this.installDir, ".build.info"), "utf8").catch(() => {
      throw new InstallNotFoundError(this.installDir);
    });
    const entries = parseBuildInfo(buildInfo);
    const entry = entries.find((candidate) => candidate.product === product);
    if (entry === undefined) {
      throw new ProductNotFoundError(product, [...new Set(entries.map((candidate) => candidate.product))]);
    }
    if (entry.version !== build) {
      throw new InstallMismatchError(product, build, entry.version);
    }
    const reader = await ArchiveReader.open(this.installDir, product);
    if (reader.buildNumber() !== buildNumber) {
      reader.close();
      throw new InstallMismatchError(product, build, String(reader.buildNumber()));
    }
    return reader;
  }
}
