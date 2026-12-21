#!/usr/bin/env node
import { parseArgs } from "node:util";
import { newestClientData } from "./clientData.ts";
import { runPreviewCommand } from "./preview.ts";

const USAGE = `usage: wow-storybook preview <addonDir> [--story <name>] [--out <png>] [--report <txt>] [--json <file>] [--addons-root <dir>] [--client-data <dir>] [--install <dir>] [--full]`;

async function preview(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      story: { type: "string" },
      out: { type: "string", default: "preview.png" },
      report: { type: "string" },
      json: { type: "string" },
      "addons-root": { type: "string" },
      "client-data": { type: "string" },
      install: { type: "string" },
      full: { type: "boolean" },
    },
  });
  const [addonDir] = positionals;
  if (addonDir === undefined) {
    process.stderr.write(`${USAGE}\n`);
    return 2;
  }
  const clientData = values["client-data"] ?? (await newestClientData("client-data"));
  const install = values.install ?? process.env["WOW_INSTALL"];
  const result = await runPreviewCommand({
    addonDir,
    out: values.out,
    ...(values.story === undefined ? {} : { story: values.story }),
    ...(values.report === undefined ? {} : { report: values.report }),
    ...(values.json === undefined ? {} : { json: values.json }),
    ...(values["addons-root"] === undefined ? {} : { addonsRoot: values["addons-root"] }),
    ...(clientData === null ? {} : { clientData }),
    ...(install === undefined ? {} : { install }),
    ...(values.full === undefined ? {} : { full: values.full }),
  });
  process.stdout.write(`${result.text}\n`);
  return result.exitCode;
}

const COMMANDS: Record<string, (args: string[]) => Promise<number>> = { preview };

export async function main(argv: string[]): Promise<number> {
  const [name, ...rest] = argv;
  const command = name === undefined ? undefined : COMMANDS[name];
  if (command === undefined) {
    process.stderr.write(`${USAGE}\n`);
    return 2;
  }
  return command(rest);
}

if (import.meta.main) {
  process.exitCode = await main(process.argv.slice(2));
}
