import { ApiDocsSchema } from "@wow-storybook/contracts";
import { describe, expect, it } from "vitest";
import { parseApiDocs } from "../src/api-docs.ts";

const SYSTEM = `
local Thing =
{
	Name = "Thing",
	Type = "System",
	Namespace = "C_Thing",
	Functions =
	{
		{ Name = "Plain", Type = "Function" },
		{
			Name = "Get",
			Type = "Function",
			Arguments = { { Name = "id", Type = "number", Nilable = false } },
			Returns =
			{
				{ Name = "ok", Type = "bool", Nilable = false, Default = true },
				{ Name = "label", Type = "cstring", Nilable = true },
				{ Name = "kind", Type = "ThingKind", Nilable = false, Default = Enum.ThingKind.Big },
			},
		},
	},
	Tables =
	{
		{
			Name = "ThingKind",
			Type = "Enumeration",
			NumValues = 2,
			Fields =
			{
				{ Name = "Small", Type = "ThingKind", EnumValue = 0 },
				{ Name = "Big", Type = "ThingKind", EnumValue = 1 },
			},
		},
		{
			Name = "ThingConstants",
			Type = "Constants",
			Values =
			{
				{ Name = "MAX_THINGS", Type = "number", Value = 12 },
				{ Name = "PREFIX", Type = "cstring", Value = "t_" },
			},
		},
		{ Name = "ThingInfo", Type = "Structure", Fields = { { Name = "x", Type = "number", Nilable = false } } },
	},
};
APIDocumentation:AddDocumentationTable(Thing);
`;

const GLOBAL = `
local Globals =
{
	Name = "Globals",
	Type = "System",
	Functions = { { Name = "DoGlobal", Type = "Function", Returns = { { Name = "n", Type = "number", Nilable = false } } } },
};
local Widget = { Name = "Widget", Type = "ScriptObject", Functions = { { Name = "SetIt", Type = "Function" } } };
`;

describe("parseApiDocs", () => {
  it("builds full function names with their returns", () => {
    const { docs } = parseApiDocs([SYSTEM, GLOBAL]);
    expect(docs.functions).toEqual([
      { name: "C_Thing.Plain", returns: [] },
      {
        name: "C_Thing.Get",
        returns: [
          { name: "ok", type: "bool", nilable: false, default: true },
          { name: "label", type: "cstring", nilable: true },
          { name: "kind", type: "ThingKind", nilable: false },
        ],
      },
      { name: "DoGlobal", returns: [{ name: "n", type: "number", nilable: false }] },
    ]);
  });

  it("produces output the contract schema accepts", () => {
    expect(ApiDocsSchema.safeParse(parseApiDocs([SYSTEM, GLOBAL]).docs).success).toBe(true);
  });

  it("collects enums and constants and ignores structures and script objects", () => {
    const { docs } = parseApiDocs([SYSTEM]);
    expect(docs.enums).toEqual({ ThingKind: { Small: 0, Big: 1 } });
    expect(docs.constants).toEqual({ ThingConstants: { MAX_THINGS: 12, PREFIX: "t_" } });
  });

  it("keeps negative enum values and constants", () => {
    const { docs } = parseApiDocs([
      `local Signed = { Name = "Signed", Type = "System", Tables = {
        { Name = "Slot", Type = "Enumeration", Fields = { { Name = "None", Type = "Slot", EnumValue = -1 }, { Name = "First", Type = "Slot", EnumValue = 0 } } },
        { Name = "SlotConstants", Type = "Constants", Values = { { Name = "NO_SLOT", Type = "Slot", Value = -1 }, { Name = "SCALE", Type = "number", Value = -0.5 } } },
      } };`,
    ]);
    expect(docs.enums).toEqual({ Slot: { None: -1, First: 0 } });
    expect(docs.constants).toEqual({ SlotConstants: { NO_SLOT: -1, SCALE: -0.5 } });
  });

  it("counts sources that hold no documentation table", () => {
    expect(parseApiDocs([SYSTEM, "this is not lua {{{", ""]).unparsed).toBe(2);
  });
});
