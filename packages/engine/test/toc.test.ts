import { describe, expect, it } from "vitest";
import { loadsInThisClient, parseToc } from "../src/loader/toc.ts";

const toc = (...lines: string[]) => parseToc("Some/Some.toc", lines.join("\n"));

describe("TOC dependencies", () => {
  it("collects required dependencies from every Dep, Dependencies and RequiredDeps line, in order", () => {
    const parsed = toc("## Dependencies: Alpha, Beta", "## Dep: Gamma", "## RequiredDeps: Delta", "## RequiredDep: Epsilon", "## dependencies: Zeta");
    expect(parsed.dependencies).toEqual(["Alpha", "Beta", "Gamma", "Delta", "Epsilon", "Zeta"]);
    expect(parsed.optionalDependencies).toEqual([]);
  });

  it("collects optional dependencies from OptionalDeps and OptionalDep lines", () => {
    const parsed = toc("## OptionalDeps: LibOne,  LibTwo ,", "## OptionalDep: LibThree");
    expect(parsed.optionalDependencies).toEqual(["LibOne", "LibTwo", "LibThree"]);
    expect(parsed.dependencies).toEqual([]);
  });

  it("ignores a directive whose load conditions do not hold and strips them from one whose conditions hold", () => {
    const parsed = toc(
      "## Dep: Shared [AllowLoadGameType mainline]",
      "## Dep: ClassicOnly [AllowLoadGameType classic]",
      "## Dep: GlueOnly [AllowLoad glue]",
      "## Dep: GameOnly [AllowLoad game] [AllowLoadGameType camelot]",
      "## AllowLoad: both [AllowLoadGameType mainline]",
      "## AllowLoad: game [AllowLoadGameType classic]",
    );
    expect(parsed.dependencies).toEqual(["Shared", "GameOnly"]);
    expect(parsed.metadata.get("allowload")).toBe("both");
    expect(parsed.problems).toEqual([]);
  });

  it("keeps a directive value whose trailing brackets are not load conditions", () => {
    const parsed = toc("## Title: My Addon [Beta]");
    expect(parsed.metadata.get("title")).toBe("My Addon [Beta]");
    expect(parsed.problems).toEqual([]);
  });
});

describe("TOC file lines", () => {
  it("replaces [Family] with Mainline and [Game] with Camelot", () => {
    expect(toc("[Family]\\Util.lua", "[Game]\\Overrides.lua [AllowLoadGameType camelot]", "[family]/Lower.lua").files).toEqual([
      "Mainline/Util.lua",
      "Camelot/Overrides.lua",
      "Mainline/Lower.lua",
    ]);
  });

  it("loads game and both files, global-environment files and files for another environment, and skips glue and bootstrap files", () => {
    const parsed = toc(
      "Game.lua [AllowLoad Game]",
      "Both.lua [AllowLoad both]",
      "Glue.lua [AllowLoad Glue]",
      "Global.lua [AllowLoadEnvironment Global]",
      "Secure.lua [LoadIntoEnvironment secure]",
      "Bootstrap.lua [Bootstrap]",
    );
    expect(parsed.files).toEqual(["Game.lua", "Both.lua", "Global.lua", "Secure.lua"]);
    expect(parsed.problems).toEqual([]);
  });
});

describe("loadsInThisClient", () => {
  it("is true without load restrictions and for game, both and this client's game types", () => {
    expect(loadsInThisClient(toc("## Title: Plain"))).toBe(true);
    expect(loadsInThisClient(toc("## AllowLoad: Game"))).toBe(true);
    expect(loadsInThisClient(toc("## AllowLoad: Both", "## AllowLoadGameType: classic, camelot"))).toBe(true);
  });

  it("is false for glue-only addons, other game types and an excluded game type", () => {
    expect(loadsInThisClient(toc("## AllowLoad: Glue"))).toBe(false);
    expect(loadsInThisClient(toc("## AllowLoadGameType: classic, standard"))).toBe(false);
    expect(loadsInThisClient(toc("## ExcludeLoadGameType: camelot"))).toBe(false);
  });
});
