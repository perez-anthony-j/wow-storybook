import { ADDON_FAKES_DIRECTORY, SHIPPED_FAKES_DIRECTORY, STORY_DIRECTORY, type NodeOwner } from "@wow-storybook/contracts";
import { CLIENT_OWNER, type OwnerSource } from "../frames/index.ts";

const RANK: Readonly<Record<NodeOwner["kind"], number>> = { client: 0, fake: 1, story: 2, dependency: 3, addon: 4 };
const FAKE: NodeOwner = { kind: "fake", addon: null };

interface Folder {
  readonly prefix: string;
  readonly owner: NodeOwner;
}

/**
 * Says whose code is running. Each file on the Lua call stack belongs to
 * the folder it is under: the previewed addon's `stories/fakes` and the
 * shipped fakes are `fake`, its other `stories` are `story`, the rest of
 * its folder is `addon`, a dependency's folder is that dependency, and
 * anything else is the client's. The running owner is the highest ranked
 * of those files and of the addon whose files the host is loading, ranked
 * addon, dependency, story, fake, client, the innermost winning among
 * dependencies. While the client's own addons load it is the client
 * without looking at the stack.
 */
export class Ownership implements OwnerSource {
  private readonly folders: Folder[] = [{ prefix: `${SHIPPED_FAKES_DIRECTORY}/`.toLowerCase(), owner: FAKE }];
  private readonly byFile = new Map<string, NodeOwner>();
  private readonly callerFiles: () => readonly string[];
  private loading: NodeOwner | null = null;

  /** `callerFiles` returns the file of each level of the Lua call stack, innermost first. */
  constructor(callerFiles: () => readonly string[], addon: string) {
    this.callerFiles = callerFiles;
    this.addFolder(addon, { kind: "addon", addon });
    this.addFolder(`${addon}/${STORY_DIRECTORY}`, { kind: "story", addon: null });
    this.addFolder(`${addon}/${ADDON_FAKES_DIRECTORY}`, FAKE);
  }

  /** Files under the AddOns-relative `folder` belong to `owner`, unless a longer folder holds them. */
  addFolder(folder: string, owner: NodeOwner): void {
    this.folders.push({ prefix: `${folder}/`.toLowerCase(), owner });
    this.folders.sort((left, right) => right.prefix.length - left.prefix.length);
    this.byFile.clear();
  }

  /** Runs `action` with the host loading `owner`'s files. */
  during(owner: NodeOwner, action: () => void): void {
    const previous = this.loading;
    this.loading = owner;
    try {
      action();
    } finally {
      this.loading = previous;
    }
  }

  /** Whether the host is loading the client's own addons. */
  get loadingClient(): boolean {
    return this.loading?.kind === "client";
  }

  running(): NodeOwner {
    if (this.loading?.kind === "client" || this.loading?.kind === "addon") return this.loading;
    let best = this.loading ?? CLIENT_OWNER;
    for (const file of this.callerFiles()) {
      const owner = this.ownerOfFile(file);
      if (RANK[owner.kind] > RANK[best.kind]) best = owner;
      if (best.kind === "addon") break;
    }
    return best;
  }

  private ownerOfFile(file: string): NodeOwner {
    const known = this.byFile.get(file);
    if (known !== undefined) return known;
    const lower = file.toLowerCase();
    const owner = this.folders.find((folder) => lower.startsWith(folder.prefix))?.owner ?? CLIENT_OWNER;
    this.byFile.set(file, owner);
    return owner;
  }
}
