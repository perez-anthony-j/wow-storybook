#!/usr/bin/env node
import { parseArgs } from "node:util";
import { resolve } from "node:path";
import {
  ArchiveReaderError,
  ClientTableUnavailableError,
  Db2FormatError,
  InstallNotFoundError,
  ProductNotFoundError,
  extractClientData,
  type ProgressEvent,
} from "./index.ts";

const USAGE = "usage: extract --install <dir> [--product wowf] [--out client-data]";

function report(event: ProgressEvent): void {
  const counts = event.total === undefined ? "" : ` ${event.done}/${event.total}`;
  process.stdout.write(`[${event.phase}] ${event.message}${counts}\n`);
}

async function main(argv: string[]): Promise<number> {
  const { values } = parseArgs({
    args: argv,
    options: {
      install: { type: "string" },
      product: { type: "string", default: "wowf" },
      out: { type: "string", default: "client-data" },
    },
  });
  if (values.install === undefined) {
    process.stderr.write(`${USAGE}\n`);
    return 2;
  }
  const started = Date.now();
  try {
    const manifest = await extractClientData({
      installDir: resolve(values.install),
      product: values.product,
      outDir: resolve(values.out),
      onProgress: report,
    });
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    process.stdout.write(
      [
        "",
        `Product ${manifest.product}, build ${manifest.build}, interface ${manifest.interfaceVersion}`,
        `${manifest.counts.interfaceFiles} interface files, ${manifest.counts.fonts} fonts, ${manifest.counts.textureIndex} textures indexed`,
        `${manifest.counts.apiFunctions} global API functions, ${manifest.counts.apiNamespaceMembers} namespaced functions, ${manifest.counts.apiEvents} events`,
        `${manifest.counts.apiDocFunctions} documented functions, ${manifest.counts.apiDocEnums} enums, ${manifest.counts.apiDocConstants} constants tables`,
        `${manifest.counts.globalStrings} global strings, ${manifest.counts.uiColors} UI colours, ${manifest.counts.atlases} atlases`,
        `${manifest.counts.unreadable} files skipped (encrypted or not stored locally)`,
        `${(manifest.totalBytes / 1024 / 1024).toFixed(1)} MiB written in ${seconds}s`,
        "",
      ].join("\n"),
    );
    return 0;
  } catch (error) {
    if (
      error instanceof InstallNotFoundError ||
      error instanceof ProductNotFoundError ||
      error instanceof ArchiveReaderError ||
      error instanceof ClientTableUnavailableError ||
      error instanceof Db2FormatError
    ) {
      process.stderr.write(`${error.message}\n`);
      return 1;
    }
    throw error;
  }
}

process.exitCode = await main(process.argv.slice(2));
