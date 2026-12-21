import { describe, expect, it } from "vitest";
import { parseApiDocumentation } from "../src/api-names.ts";
import { parseTopLevelTables } from "../src/lua-table.ts";

const NAMESPACED = `
local ExampleMap =
{
	Name = "ExampleMap",
	Type = "System",
	Namespace = "C_ExampleMap",
	Environment = "All",

	Functions =
	{
		{
			Name = "GetThing",
			Type = "Function",
			SecretArguments = "AllowedWhenUntainted",
			Arguments =
			{
				{ Name = "id", Type = "number", Nilable = false },
			},
			Returns =
			{
				{ Name = "thing", Type = "string", Nilable = false, Default = Enum.Thing.One },
			},
		},
		{
			Name = "SetThing",
			Type = "Function",
		},
	},

	Events =
	{
		{
			Name = "ExampleMapOpen",
			Type = "Event",
			LiteralName = "EXAMPLE_MAP_OPEN",
			Payload = { { Name = "id", Type = "number", Nilable = false } },
		},
	},

	Tables =
	{
		{
			Name = "ExampleInfo",
			Type = "Structure",
			Fields = { { Name = "x", Type = "number", Nilable = false } },
		},
	},
};

APIDocumentation:AddDocumentationTable(ExampleMap);
`;

const GLOBAL = `
-- a comment with Name = "Ignored"
local Globals =
{
	Name = "Globals",
	Type = "System",
	Functions =
	{
		{ Name = "DoGlobal", Type = "Function" },
		{ Name = "Other", Type = "Function", Documentation = { "text with \\"quotes\\"" } },
	},
	Events = {},
};
APIDocumentation:AddDocumentationTable(Globals);
`;

describe("parseApiDocumentation", () => {
  it("collects namespaced functions and events, not table or argument names", () => {
    const api = parseApiDocumentation([NAMESPACED]);
    expect(api.namespaces).toEqual({
      C_ExampleMap: { functions: ["GetThing", "SetThing"], events: ["EXAMPLE_MAP_OPEN"] },
    });
    expect(api.functions).toEqual([]);
    expect(api.events).toEqual(["EXAMPLE_MAP_OPEN"]);
  });

  it("treats systems without a namespace as global functions", () => {
    const api = parseApiDocumentation([GLOBAL, NAMESPACED]);
    expect(api.functions).toEqual(["DoGlobal", "Other"]);
    expect(Object.keys(api.namespaces)).toEqual(["C_ExampleMap"]);
  });

  it("ignores tables that are not systems", () => {
    const api = parseApiDocumentation(['local Enums = { Name = "E", Type = "Enumeration", Functions = { { Name = "x" } } };']);
    expect(api).toEqual({ functions: [], namespaces: {}, events: [] });
  });
});

describe("parseTopLevelTables", () => {
  it("handles long strings, negative numbers and expression values", () => {
    const [found] = parseTopLevelTables('local T = { a = [[x]], b = -3, c = f(1, {2}), d = true, [ "k" ] = "v", "pos" }');
    const fields = Object.fromEntries(found?.table.fields ?? []);
    expect(fields).toEqual({ a: "x", b: null, c: null, d: true, k: "v" });
    expect(found?.table.items).toEqual(["pos"]);
  });
});
