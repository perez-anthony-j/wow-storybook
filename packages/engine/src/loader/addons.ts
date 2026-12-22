import { CLIENT_ADDONS_DIRECTORY, type AddonFiles } from "@wow-storybook/contracts";
import { AddonDirectory, loadsInThisClient, parseToc, type Toc } from "./toc.ts";

/**
 * The client addons the preview loads, with everything they depend on: the
 * ones that define the stock templates addons inherit from and the secure
 * handler templates.
 */
export const CLIENT_ROOT_ADDONS: readonly string[] = ["Blizzard_FrameXML", "Blizzard_RestrictedAddOnEnvironment"];

/** An addon found on disk: its name, its folder and its TOC. */
export interface FoundAddon {
  readonly name: string;
  readonly directory: AddonDirectory;
  readonly toc: Toc;
}

/** Why an addon was not loaded. `file` is its TOC. */
export interface AddonProblem {
  readonly addon: string;
  readonly file: string | null;
  readonly message: string;
}

/** Addons to load, dependencies first, and the addons left out because a required dependency failed. */
export interface LoadOrder {
  readonly addons: readonly FoundAddon[];
  readonly problems: readonly AddonProblem[];
}

/**
 * Looks an addon up by the name a TOC gives it: the addon, `"loaded"` when
 * it is already loaded by other means, or null when there is none.
 */
export type FindAddon = (name: string) => Promise<FoundAddon | "loaded" | null>;

/**
 * The addon whose folder is `folder`, looked up without regard to case,
 * with its most specific TOC, or null when it has no readable TOC. Its name
 * is the folder's name as stored.
 */
export async function openAddon(files: AddonFiles, folder: string): Promise<FoundAddon | null> {
  const directory = await AddonDirectory.open(files, folder);
  const tocPath = directory.tocPath();
  const text = tocPath === null ? null : await files.readText(tocPath);
  if (tocPath === null || text === null) return null;
  const storedFolder = tocPath.slice(0, tocPath.lastIndexOf("/"));
  return { name: storedFolder.slice(storedFolder.lastIndexOf("/") + 1), directory, toc: parseToc(tocPath, text.replace(/^\uFEFF/, "")) };
}

class Resolver {
  readonly addons: FoundAddon[] = [];
  readonly problems: AddonProblem[] = [];
  private readonly find: FindAddon;
  private readonly states = new Map<string, "visiting" | "loaded" | "missing" | "failed">();

  constructor(find: FindAddon, visiting: readonly string[]) {
    this.find = find;
    for (const name of visiting) this.states.set(name.toLowerCase(), "visiting");
  }

  async visit(name: string): Promise<"loaded" | "missing" | "failed"> {
    const key = name.toLowerCase();
    const state = this.states.get(key);
    if (state !== undefined) return state === "visiting" ? "loaded" : state;
    this.states.set(key, "visiting");
    const found = await this.find(name);
    const outcome = found === null ? "missing" : found === "loaded" ? "loaded" : await this.load(found);
    this.states.set(key, outcome);
    return outcome;
  }

  async dependencies(name: string, toc: Toc): Promise<boolean> {
    let satisfied = true;
    for (const dependency of toc.dependencies) {
      const outcome = await this.visit(dependency);
      if (outcome === "loaded") continue;
      if (satisfied) {
        const reason = outcome === "missing" ? "is missing" : "was not loaded";
        this.problems.push({ addon: name, file: toc.path, message: `${name} was not loaded: its dependency ${dependency} ${reason}` });
      }
      satisfied = false;
    }
    for (const dependency of toc.optionalDependencies) await this.visit(dependency);
    return satisfied;
  }

  private async load(found: FoundAddon): Promise<"loaded" | "failed"> {
    if (!loadsInThisClient(found.toc)) return "failed";
    if (!(await this.dependencies(found.name, found.toc))) return "failed";
    this.addons.push(found);
    return "loaded";
  }
}

/**
 * The dependencies of the addon `name` with TOC `toc`, in load order, each
 * once: required ones, then optional ones, each after its own dependencies.
 * `satisfied` is false when a required dependency is missing or did not
 * load, in which case the client does not load the addon. A missing
 * optional dependency is skipped without a problem. Names compare without
 * regard to case.
 */
export async function dependencyLoadOrder(toc: Toc, name: string, find: FindAddon): Promise<LoadOrder & { readonly satisfied: boolean }> {
  const resolver = new Resolver(find, [name]);
  const satisfied = await resolver.dependencies(name, toc);
  return { addons: resolver.addons, problems: resolver.problems, satisfied };
}

/**
 * {@link CLIENT_ROOT_ADDONS} and their dependencies under
 * {@link CLIENT_ADDONS_DIRECTORY}, in load order. Addons the client does not
 * load (`AllowLoad: Glue`, another game type) count as missing. Each addon
 * is named as the first TOC that depends on it spells it, since the
 * extracted folders are lower-cased. Empty when `files` holds no client
 * code.
 */
export async function clientLoadOrder(files: AddonFiles): Promise<LoadOrder> {
  const resolver = new Resolver(async (name) => {
    const found = await openAddon(files, `${CLIENT_ADDONS_DIRECTORY}/${name.toLowerCase()}`);
    return found === null ? null : { ...found, name };
  }, []);
  for (const root of CLIENT_ROOT_ADDONS) await resolver.visit(root);
  return { addons: resolver.addons, problems: resolver.problems };
}
