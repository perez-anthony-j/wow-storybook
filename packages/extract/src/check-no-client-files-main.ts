#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { findClientFiles } from "./check-no-client-files.ts";

const found = findClientFiles(readFileSync(0, "utf8").split("\n"));
console.log(found.join("\n"));
process.exit(found.length === 0 ? 0 : 1);
