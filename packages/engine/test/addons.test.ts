import { CLIENT_ADDONS_DIRECTORY } from "@wow-storybook/contracts";
import { describe, expect, it } from "vitest";
import { CLIENT_ROOT_ADDONS, clientLoadOrder, dependencyLoadOrder, openAddon, type FindAddon } from "../src/loader/addons.ts";
import { parseToc } from "../src/loader/toc.ts";
import { memoryFiles } from "./fixtures/files.ts";

function siblings(files: Record<string, string>, loaded: readonly string[] = []): FindAddon {
  const store = memoryFiles(files);
  return async (name) => (loaded.includes(name) ? "loaded" : openAddon(store, name));
}

const main = (text: string) => parseToc("Main/Main.toc", text);

describe("dependencyLoadOrder", () => {
  it("orders dependencies before the addons that need them, each once", async () => {
    const order = await dependencyLoadOrder(
      main("## Dependencies: Alpha, Beta\n## OptionalDeps: Gamma"),
      "Main",
      siblings({
        "Alpha/Alpha.toc": "## Dependencies: Shared",
        "Beta/Beta.toc": "## RequiredDeps: Shared, Alpha",
        "Gamma/Gamma.toc": "",
        "Shared/Shared.toc": "",
      }),
    );
    expect(order.addons.map((addon) => addon.name)).toEqual(["Shared", "Alpha", "Beta", "Gamma"]);
    expect(order.satisfied).toBe(true);
    expect(order.problems).toEqual([]);
  });

  it("is not satisfied when a required dependency is missing, and skips a missing optional one silently", async () => {
    const order = await dependencyLoadOrder(main("## Dependencies: Gone\n## OptionalDeps: AlsoGone"), "Main", siblings({}));
    expect(order.satisfied).toBe(false);
    expect(order.addons).toEqual([]);
    expect(order.problems).toEqual([{ addon: "Main", file: "Main/Main.toc", message: "Main was not loaded: its dependency Gone is missing" }]);
  });

  it("does not load a dependency whose own required dependency is missing, nor the addons that need it", async () => {
    const order = await dependencyLoadOrder(
      main("## Dependencies: Broken\n## OptionalDeps: Fine"),
      "Main",
      siblings({ "Broken/Broken.toc": "## Dependencies: Gone", "Fine/Fine.toc": "" }),
    );
    expect(order.addons.map((addon) => addon.name)).toEqual(["Fine"]);
    expect(order.satisfied).toBe(false);
    expect(order.problems).toEqual([
      { addon: "Broken", file: "Broken/Broken.toc", message: "Broken was not loaded: its dependency Gone is missing" },
      { addon: "Main", file: "Main/Main.toc", message: "Main was not loaded: its dependency Broken was not loaded" },
    ]);
  });

  it("does not load an optional dependency that the client does not load", async () => {
    const order = await dependencyLoadOrder(main("## OptionalDeps: ClassicLib"), "Main", siblings({ "ClassicLib/ClassicLib.toc": "## AllowLoadGameType: classic" }));
    expect(order.addons).toEqual([]);
    expect(order.satisfied).toBe(true);
  });

  it("treats an addon the finder reports as loaded as satisfied without loading it again", async () => {
    const order = await dependencyLoadOrder(main("## Dependencies: Blizzard_Thing, Lib"), "Main", siblings({ "Lib/Lib.toc": "## Dependencies: Blizzard_Thing" }, ["Blizzard_Thing"]));
    expect(order.addons.map((addon) => addon.name)).toEqual(["Lib"]);
    expect(order.satisfied).toBe(true);
  });

  it("matches names without regard to case and survives a dependency cycle", async () => {
    const order = await dependencyLoadOrder(
      main("## Dependencies: lib, Other"),
      "Main",
      siblings({ "lib/lib.toc": "## Dependencies: Other", "Other/Other.toc": "## Dependencies: LIB, Main" }),
    );
    expect(order.addons.map((addon) => addon.name)).toEqual(["Other", "lib"]);
    expect(order.satisfied).toBe(true);
  });
});

describe("clientLoadOrder", () => {
  const folder = (name: string) => `${CLIENT_ADDONS_DIRECTORY}/${name.toLowerCase()}`;

  it("returns the closure of the root client addons in load order from lower-cased folders, without load-on-demand-only addons it does not need", async () => {
    const [root = ""] = CLIENT_ROOT_ADDONS;
    const files = memoryFiles({
      [`${folder(root)}/${root.toLowerCase()}.toc`]: "## Dep: Blizzard_Base\n## Dep: Blizzard_ClassicOnly [AllowLoadGameType classic]",
      [`${folder("Blizzard_Base")}/blizzard_base.toc`]: "## Title: Base",
      [`${folder("Blizzard_ClassicOnly")}/blizzard_classiconly.toc`]: "",
      [`${folder("Blizzard_Unrelated")}/blizzard_unrelated.toc`]: "",
    });
    const order = await clientLoadOrder(files);
    expect(order.addons.map((addon) => [addon.name, addon.directory.addon, addon.toc.path])).toEqual([
      ["Blizzard_Base", folder("Blizzard_Base"), `${folder("Blizzard_Base")}/blizzard_base.toc`],
      [root, folder(root), `${folder(root)}/${root.toLowerCase()}.toc`],
    ]);
  });

  it("is empty when there is no client code", async () => {
    expect(await clientLoadOrder(memoryFiles({ "MyAddon/MyAddon.toc": "" }))).toEqual({ addons: [], problems: [] });
  });
});
