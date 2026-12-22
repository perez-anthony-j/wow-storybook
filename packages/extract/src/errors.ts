export class InstallNotFoundError extends Error {
  readonly installDir: string;

  constructor(installDir: string) {
    super(`No WoW install found at ${installDir}: .build.info is missing`);
    this.name = "InstallNotFoundError";
    this.installDir = installDir;
  }
}

export class ProductNotFoundError extends Error {
  readonly product: string;
  readonly available: readonly string[];

  constructor(product: string, available: readonly string[]) {
    super(`Product ${product} is not in this install. Products found: ${available.join(", ")}`);
    this.name = "ProductNotFoundError";
    this.product = product;
    this.available = available;
  }
}

export class InstallMismatchError extends Error {
  readonly product: string;
  readonly expected: string;
  readonly found: string;

  constructor(product: string, expected: string, found: string) {
    super(`The install holds ${product} build ${found}, but the client data is for build ${expected}. Run the extract command again.`);
    this.name = "InstallMismatchError";
    this.product = product;
    this.expected = expected;
    this.found = found;
  }
}

export class ArchiveReaderError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "ArchiveReaderError";
  }
}

export class ManifestNotFoundError extends Error {
  readonly dir: string;

  constructor(dir: string) {
    super(`No manifest.json in ${dir}. Run the extract command first.`);
    this.name = "ManifestNotFoundError";
    this.dir = dir;
  }
}

export class TextureUnavailableError extends Error {
  readonly texturePath: string;

  constructor(texturePath: string, reason: string) {
    super(`Texture ${texturePath} is unavailable: ${reason}`);
    this.name = "TextureUnavailableError";
    this.texturePath = texturePath;
  }
}

export class Db2FormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "Db2FormatError";
  }
}

export class ClientTableUnavailableError extends Error {
  readonly fileDataId: number;

  constructor(name: string, fileDataId: number) {
    super(`${name} (file ${fileDataId}) is not readable from the game archives`);
    this.name = "ClientTableUnavailableError";
    this.fileDataId = fileDataId;
  }
}
