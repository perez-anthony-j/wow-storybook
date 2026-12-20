import { describe, expect, it } from "vitest";
import { RecordingNotFoundError, SavedVariablesParseError, parseSavedVariables, readRecording } from "../src/savedVariables.ts";

const FILE = `PreviewRecorderDB = {
	["recordings"] = {
		["MyAddon"] = {
			["main"] = {
				["schemaVersion"] = 1,
				["addon"] = "MyAddon",
				["story"] = "main",
				["clientBuild"] = "11.0.2.56789",
				["interfaceVersion"] = 110002,
				["uiScale"] = 0.5333,
				["screen"] = {
					["width"] = 1365.33,
					["height"] = 768,
				},
				["frames"] = {
					{
						["path"] = "MyAddonFrame",
						["objectType"] = "Frame",
						["shown"] = true,
						["rect"] = {
							["left"] = 100,
							["bottom"] = -20.5,
							["width"] = 300,
							["height"] = 200,
						},
					}, -- [1]
					{
						["path"] = "MyAddonFrame.c1",
						["objectType"] = "Button",
						["shown"] = false,
						["rect"] = false,
					}, -- [2]
				},
			},
		},
	},
}
`;

describe("parseSavedVariables", () => {
  it("parses the client output shape", () => {
    const result = parseSavedVariables(FILE);
    expect(result).toEqual({
      PreviewRecorderDB: {
        recordings: {
          MyAddon: {
            main: {
              schemaVersion: 1,
              addon: "MyAddon",
              story: "main",
              clientBuild: "11.0.2.56789",
              interfaceVersion: 110002,
              uiScale: 0.5333,
              screen: { width: 1365.33, height: 768 },
              frames: [
                {
                  path: "MyAddonFrame",
                  objectType: "Frame",
                  shown: true,
                  rect: { left: 100, bottom: -20.5, width: 300, height: 200 },
                },
                { path: "MyAddonFrame.c1", objectType: "Button", shown: false, rect: false },
              ],
            },
          },
        },
      },
    });
  });

  it("parses scalars", () => {
    expect(
      parseSavedVariables(`A = -1.5
B = 1e3
C = 0x1F
D = -0x10
E = 2.5E-1
F = true
G = false
H = nil
I = "say \\"hi\\"\\n\\\\ \\65"
J = 'it\\'s'`),
    ).toEqual({ A: -1.5, B: 1000, C: 31, D: -16, E: 0.25, F: true, G: false, H: null, I: 'say "hi"\n\\ A', J: "it's" });
  });

  it("decodes escaped UTF-8 byte sequences as UTF-8", () => {
    expect(parseSavedVariables('A = "caf\\195\\169 \\226\\130\\172 \\240\\159\\152\\128"\nB = "caf\u00e9"')).toEqual({
      A: "caf\u00e9 \u20ac \u{1F600}",
      B: "caf\u00e9",
    });
  });

  it("treats a backslash before a line break as a newline", () => {
    expect(parseSavedVariables('A = "a\\\nb"\nB = "c\\\r\nd"\nC = 1')).toEqual({ A: "a\nb", B: "c\nd", C: 1 });
  });

  it("parses long strings and block comments", () => {
    expect(
      parseSavedVariables(
        "--[[ block\ncomment ]] A = [[one\ntwo]]\n--[==[ x ]] y ]==] B = [=[\nfirst]]kept]=]\nC = { [[p]], [==[q]==] }\n-- [[ not a block\nD = 4",
      ),
    ).toEqual({ A: "one\ntwo", B: "first]]kept", C: ["p", "q"], D: 4 });
  });

  it("counts lines through block comments and long strings", () => {
    expect(() => parseSavedVariables("--[[\n\n]] A = [[\n\n]]\nB = ,")).toThrow(/line 6/);
  });

  it("parses tables of every key style", () => {
    expect(parseSavedVariables(`T = { 10, 20, -- [2]\n x = 1, ["y z"] = { [1] = "a", [2] = "b" }, [5] = 9; }`)).toEqual({
      T: { 1: 10, 2: 20, x: 1, "y z": ["a", "b"], 5: 9 },
    });
  });

  it("turns empty and consecutive tables into arrays", () => {
    expect(parseSavedVariables(`A = {}\nB = { [2] = "b", [1] = "a" }\nC = { [2] = "b" }`)).toEqual({
      A: [],
      B: ["a", "b"],
      C: { 2: "b" },
    });
  });

  it("ignores comments", () => {
    expect(parseSavedVariables(`-- header\nA = 1 -- trailing\n-- B = 2\n`)).toEqual({ A: 1 });
  });

  it("reports the line of malformed input", () => {
    const error = (() => {
      try {
        parseSavedVariables(`A = 1\nB = {\n  x = ,\n}`);
      } catch (caught) {
        return caught;
      }
      return null;
    })();
    expect(error).toBeInstanceOf(SavedVariablesParseError);
    expect(error).toMatchObject({ line: 3 });
  });

  it("rejects unterminated strings and tables", () => {
    expect(() => parseSavedVariables(`A = "abc\nB = 1`)).toThrow(/line 1/);
    expect(() => parseSavedVariables(`A = {\n 1,\n`)).toThrow(/line 3.*unterminated table/);
  });

  it("rejects a missing assignment", () => {
    expect(() => parseSavedVariables(`A 1`)).toThrow(/expected "="/);
  });
});

describe("readRecording", () => {
  it("converts false rects to null and validates", () => {
    const recording = readRecording(FILE, "MyAddon", "main");
    expect(recording.clientBuild).toBe("11.0.2.56789");
    expect(recording.frames).toEqual([
      { path: "MyAddonFrame", objectType: "Frame", shown: true, rect: { left: 100, bottom: -20.5, width: 300, height: 200 } },
      { path: "MyAddonFrame.c1", objectType: "Button", shown: false, rect: null },
    ]);
  });

  it("throws a typed error when absent", () => {
    expect(() => readRecording(FILE, "Other", "main")).toThrow(RecordingNotFoundError);
    expect(() => readRecording(FILE, "MyAddon", "other")).toThrow(RecordingNotFoundError);
    expect(() => readRecording(`Other = {}`, "MyAddon", "main")).toThrow(RecordingNotFoundError);
  });
});
