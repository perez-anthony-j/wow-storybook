import { isTable, parseTopLevelTables, type LuaTable } from "./lua-table.ts";

export interface NamespaceApi {
  functions: string[];
  events: string[];
}

export interface ApiNames {
  functions: string[];
  namespaces: Record<string, NamespaceApi>;
  events: string[];
}

function stringField(table: LuaTable, key: string): string | undefined {
  const value = table.fields.get(key);
  return typeof value === "string" ? value : undefined;
}

function entries(table: LuaTable, key: string): LuaTable[] {
  const list = table.fields.get(key);
  return isTable(list) ? list.items.filter(isTable) : [];
}

function namespaceBucket(
  namespaces: Map<string, { functions: Set<string>; events: Set<string> }>,
  namespace: string,
): { functions: Set<string>; events: Set<string> } {
  const existing = namespaces.get(namespace);
  if (existing !== undefined) {
    return existing;
  }
  const created = { functions: new Set<string>(), events: new Set<string>() };
  namespaces.set(namespace, created);
  return created;
}

function sortedUnique(values: Iterable<string>): string[] {
  return [...new Set(values)].sort();
}

export function parseApiDocumentation(sources: readonly string[]): ApiNames {
  const globals = new Set<string>();
  const events = new Set<string>();
  const namespaces = new Map<string, { functions: Set<string>; events: Set<string> }>();

  for (const source of sources) {
    for (const { table } of parseTopLevelTables(source)) {
      if (stringField(table, "Type") !== "System") {
        continue;
      }
      const namespace = stringField(table, "Namespace");
      const bucket = namespace === undefined ? undefined : namespaceBucket(namespaces, namespace);
      for (const fn of entries(table, "Functions")) {
        const name = stringField(fn, "Name");
        if (name !== undefined) {
          (bucket?.functions ?? globals).add(name);
        }
      }
      for (const event of entries(table, "Events")) {
        const name = stringField(event, "LiteralName");
        if (name !== undefined) {
          events.add(name);
          bucket?.events.add(name);
        }
      }
    }
  }

  return {
    functions: sortedUnique(globals),
    namespaces: Object.fromEntries(
      [...namespaces]
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([name, bucket]) => [
          name,
          { functions: sortedUnique(bucket.functions), events: sortedUnique(bucket.events) },
        ]),
    ),
    events: sortedUnique(events),
  };
}
