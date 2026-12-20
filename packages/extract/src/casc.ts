import { CascError, Storage } from "@jamiephan/casclib";
import { ArchiveReaderError } from "./errors.ts";

export const READER_NAME = "@jamiephan/casclib";

export interface ArchiveEntry {
  fileDataId: number;
  available: boolean;
}

function archiveName(fileDataId: number): string {
  return `FILE${fileDataId.toString(16).toUpperCase().padStart(8, "0")}.dat`;
}

export class ArchiveReader {
  private readonly storage: Storage;

  private constructor(storage: Storage) {
    this.storage = storage;
  }

  static async open(installDir: string, product: string): Promise<ArchiveReader> {
    try {
      return new ArchiveReader(await Storage.openAsync(`${installDir}*${product}`));
    } catch (cause) {
      throw new ArchiveReaderError(
        `Could not open the ${product} game archives in ${installDir}: ${cause instanceof Error ? cause.message : String(cause)}`,
        { cause },
      );
    }
  }

  buildNumber(): number {
    return this.storage.getProductInfo().buildNumber;
  }

  *entries(): IterableIterator<ArchiveEntry> {
    for (const entry of this.storage.files("*")) {
      yield { fileDataId: entry.fileDataId, available: entry.available };
    }
  }

  read(fileDataId: number): Buffer | null {
    try {
      return this.storage.readFile(archiveName(fileDataId));
    } catch (cause) {
      if (cause instanceof CascError) {
        return null;
      }
      throw cause;
    }
  }

  close(): void {
    this.storage.close();
  }
}
