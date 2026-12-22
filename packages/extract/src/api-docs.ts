import type { ApiDocs, ApiReturn } from "@wow-storybook/contracts";
import { isTable, parseTopLevelTables, type LuaTable } from "./lua-table.ts";

function stringField(table: LuaTable, key: string): string | undefined {
  const value = table.fields.get(key);
  return typeof value === "string" ? value : undefined;
}

function entries(table: LuaTable, key: string): LuaTable[] {
  const list = table.fields.get(key);
  return isTable(list) ? list.items.filter(isTable) : [];
}

function parseReturn(entry: LuaTable): ApiReturn | undefined {
  const name = stringField(entry, "Name");
  const type = stringField(entry, "Type");
  if (name === undefined || type === undefined) {
    return undefined;
  }
  const fallback = entry.fields.get("Default");
  const parsed: ApiReturn = { name, type, nilable: entry.fields.get("Nilable") === true };
  if (typeof fallback === "string" || typeof fallback === "number" || typeof fallback === "boolean") {
    parsed.default = fallback;
  }
  return parsed;
}

function addEnum(enums: ApiDocs["enums"], table: LuaTable): void {
  const name = stringField(table, "Name");
  if (name === undefined) {
    return;
  }
  const members = (enums[name] ??= {});
  for (const field of entries(table, "Fields")) {
    const member = stringField(field, "Name");
    const value = field.fields.get("EnumValue");
    if (member !== undefined && typeof value === "number") {
      members[member] = value;
    }
  }
}

function addConstants(constants: ApiDocs["constants"], table: LuaTable): void {
  const name = stringField(table, "Name");
  if (name === undefined) {
    return;
  }
  const values = (constants[name] ??= {});
  for (const entry of entries(table, "Values")) {
    const key = stringField(entry, "Name");
    const value = entry.fields.get("Value");
    if (key !== undefined && (typeof value === "string" || typeof value === "number" || typeof value === "boolean")) {
      values[key] = value;
    }
  }
}

export function parseApiDocs(sources: readonly string[]): { docs: ApiDocs; unparsed: number } {
  const docs: ApiDocs = { functions: [], enums: {}, constants: {} };
  let unparsed = 0;
  for (const source of sources) {
    const tables = parseTopLevelTables(source);
    if (tables.length === 0) {
      unparsed += 1;
    }
    for (const { table } of tables) {
      for (const nested of entries(table, "Tables")) {
        const kind = stringField(nested, "Type");
        if (kind === "Enumeration") {
          addEnum(docs.enums, nested);
        } else if (kind === "Constants") {
          addConstants(docs.constants, nested);
        }
      }
      if (stringField(table, "Type") !== "System") {
        continue;
      }
      const namespace = stringField(table, "Namespace");
      for (const fn of entries(table, "Functions")) {
        const name = stringField(fn, "Name");
        if (name === undefined) {
          continue;
        }
        const returns = entries(fn, "Returns").flatMap((entry) => parseReturn(entry) ?? []);
        docs.functions.push({ name: namespace === undefined ? name : `${namespace}.${name}`, returns });
      }
    }
  }
  return { docs, unparsed };
}
