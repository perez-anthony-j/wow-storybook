import type { ApiDocs, ApiReturn } from "@wow-storybook/contracts";

const NUMBER_TYPES: ReadonlySet<string> = new Set(["number", "luaIndex", "fileID", "time_t", "Seconds", "BigUInteger"]);
const STRING_TYPES: ReadonlySet<string> = new Set(["string", "cstring", "stringView", "textureAtlas", "WOWGUID", "uiUnit"]);

function luaLiteral(value: string | number | boolean): string {
  if (typeof value !== "string") return String(value);
  return `"${value.replace(/[\\"\x00-\x1f]/g, (char) => (char === "\\" || char === '"' ? `\\${char}` : `\\${String(char.charCodeAt(0)).padStart(3, "0")}`))}"`;
}

function luaTable(values: Readonly<Record<string, string | number | boolean>>): string {
  return `{ ${Object.entries(values)
    .map(([key, value]) => `[${luaLiteral(key)}] = ${luaLiteral(value)}`)
    .join(", ")} }`;
}

function defaultValue(value: ApiReturn, enums: ApiDocs["enums"]): string {
  if (value.default !== undefined) return luaLiteral(value.default);
  if (value.nilable) return "nil";
  if (value.type === "bool") return "false";
  if (NUMBER_TYPES.has(value.type)) return "0";
  if (STRING_TYPES.has(value.type)) return '""';
  const members = Object.values(enums[value.type] ?? {});
  if (members.length > 0) return String(Math.min(...members));
  return "{}";
}

/**
 * Lua source, run with a host function `note(name, stack)`, that defines a
 * stub for every function in `docs` whose table entry is still nil: a
 * global for a bare name, a member of the namespace table (created when
 * missing) for `Namespace.Name`. Each stub passes its full name and the
 * traceback of its caller to `note`, then returns each documented value's
 * default: the documented default, nil for a nilable value, false for
 * `bool`, 0 for numbers, "" for strings, the lowest member for an
 * enumeration and a new empty table for anything else. It also adds the
 * enumerations to `Enum`, each with an `<Name>Meta` table holding its
 * `MinValue`, `MaxValue` and `NumValues`, and the constants to
 * `Constants`, member by member, without replacing values already there.
 */
export function apiStubSource(docs: ApiDocs): string {
  const lines = [
    "local note = ...",
    "local G, debugstack, rawget, rawset, pairs, type = _G, debugstack, rawget, rawset, pairs, type",
    "local function space(name)",
    "  if name == nil then return G end",
    "  local found = rawget(G, name)",
    "  if found == nil then found = {} rawset(G, name, found) end",
    "  if type(found) == 'table' then return found end",
    "end",
    "local function define(namespace, key, fn)",
    "  local target = space(namespace)",
    "  if target ~= nil and rawget(target, key) == nil then rawset(target, key, fn) end",
    "end",
    "local function merge(root, name, values)",
    "  local target = space(root)",
    "  if target == nil then return end",
    "  local found = rawget(target, name)",
    "  if found == nil then found = {} rawset(target, name, found) end",
    "  if type(found) ~= 'table' then return end",
    "  for key, value in pairs(values) do",
    "    if rawget(found, key) == nil then rawset(found, key, value) end",
    "  end",
    "end",
  ];
  for (const { name, returns } of docs.functions) {
    const dot = name.indexOf(".");
    const namespace = dot === -1 ? "nil" : luaLiteral(name.slice(0, dot));
    const values = returns.map((value) => defaultValue(value, docs.enums)).join(", ");
    lines.push(`define(${namespace}, ${luaLiteral(name.slice(dot + 1))}, function() note(${luaLiteral(name)}, debugstack(2)) return ${values} end)`);
  }
  for (const [name, members] of Object.entries(docs.enums)) {
    lines.push(`merge("Enum", ${luaLiteral(name)}, ${luaTable(members)})`);
    const values = Object.values(members);
    if (values.length === 0) continue;
    const meta = { MinValue: Math.min(...values), MaxValue: Math.max(...values), NumValues: values.length };
    lines.push(`merge("Enum", ${luaLiteral(`${name}Meta`)}, ${luaTable(meta)})`);
  }
  for (const [name, values] of Object.entries(docs.constants)) lines.push(`merge("Constants", ${luaLiteral(name)}, ${luaTable(values)})`);
  return lines.join("\n");
}
