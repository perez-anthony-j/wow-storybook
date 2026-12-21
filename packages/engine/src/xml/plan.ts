import type { AddonFiles } from "@wow-storybook/contracts";
import type {
  FontDefinition,
  FontFamilyDefinition,
  FrameDefinition,
  SourceLocation,
  UiEntry,
  UnrecognisedXml,
  XmlProblem,
} from "./definitions.ts";
import { parseXml, XmlSyntaxError, type XmlDocument } from "./parser.ts";
import { readUi } from "./reader.ts";
import type { TemplateDefinition } from "./templates.ts";

/**
 * One thing the loader does for an XML file, in order: run a Lua file named
 * by `<Script file=>`, run an inline `<Script>`, register a virtual or
 * intrinsic definition as a template, create a non-virtual top-level frame,
 * or create a font object from `<Font>` or `<FontFamily>`.
 */
export type LoadStep =
  | { readonly kind: "lua"; readonly path: string; readonly source: string }
  | { readonly kind: "inlineScript"; readonly source: string; readonly at: SourceLocation }
  | { readonly kind: "template"; readonly definition: TemplateDefinition & { readonly name: string } }
  | { readonly kind: "frame"; readonly definition: FrameDefinition }
  | { readonly kind: "font"; readonly definition: (FontDefinition | FontFamilyDefinition) & { readonly name: string } };

export interface LoadPlan {
  readonly steps: readonly LoadStep[];
  readonly problems: readonly XmlProblem[];
  readonly unrecognised: readonly UnrecognisedXml[];
}

function normalize(path: string): string {
  const segments: string[] = [];
  for (const segment of path.replaceAll("\\", "/").split("/")) {
    if (segment === "..") segments.pop();
    else if (segment !== "" && segment !== ".") segments.push(segment);
  }
  return segments.join("/");
}

function directoryOf(path: string): string {
  return path.slice(0, path.lastIndexOf("/") + 1);
}

class Planner {
  readonly steps: LoadStep[] = [];
  readonly problems: XmlProblem[] = [];
  readonly unrecognised: UnrecognisedXml[] = [];
  private readonly files: AddonFiles;
  private readonly entryPath: string;
  private readonly folder: string;
  private readonly listings = new Map<string, Promise<ReadonlyMap<string, string>>>();

  constructor(files: AddonFiles, entryPath: string) {
    this.files = files;
    this.entryPath = entryPath;
    this.folder = entryPath.slice(0, entryPath.indexOf("/") + 1).toLowerCase();
  }

  async xmlFile(path: string, at: SourceLocation | null, including: readonly string[]): Promise<void> {
    const stored = await this.resolve(path);
    if (stored !== null && including.some((file) => file.toLowerCase() === stored.toLowerCase())) {
      this.problem(at, `${stored} includes itself through ${[...including, stored].join(" -> ")}`);
      return;
    }
    const text = stored === null ? null : await this.files.readText(stored);
    if (stored === null || text === null) {
      this.problem(at, `Couldn't open ${path}`);
      return;
    }
    let document: XmlDocument;
    try {
      document = parseXml(stored, text);
    } catch (error) {
      if (!(error instanceof XmlSyntaxError)) throw error;
      this.problems.push({ message: error.message, file: error.file, line: error.line });
      return;
    }
    const { ui, problems, unrecognised } = readUi(document);
    this.problems.push(...problems);
    this.unrecognised.push(...unrecognised);
    for (const entry of ui.entries) await this.entry(entry, stored, [...including, stored]);
  }

  private async entry(entry: UiEntry, file: string, including: readonly string[]): Promise<void> {
    switch (entry.kind) {
      case "include":
        await this.xmlFile(normalize(directoryOf(file) + entry.file), entry.at, including);
        return;
      case "scriptFile": {
        const path = normalize(directoryOf(file) + entry.file);
        const stored = await this.resolve(path);
        const source = stored === null ? null : await this.files.readText(stored);
        if (stored === null || source === null) this.problem(entry.at, `Couldn't open ${path}`);
        else this.steps.push({ kind: "lua", path: stored, source });
        return;
      }
      case "inlineScript":
        this.steps.push({ kind: "inlineScript", source: entry.source, at: entry.at });
        return;
      case "font":
      case "fontFamily": {
        const { name } = entry;
        if (name === null) this.problem(entry.at, `<${entry.kind === "font" ? "Font" : "FontFamily"}> without a name`);
        else this.steps.push({ kind: "font", definition: { ...entry, name } });
        return;
      }
      case "frame":
        if (!entry.virtual && !entry.intrinsic) {
          this.steps.push({ kind: "frame", definition: entry });
          return;
        }
        this.template(entry, entry.type);
        return;
      case "texture":
      case "fontString":
        this.template(entry, entry.type);
        return;
      case "animationGroup":
        this.template(entry, "AnimationGroup");
        return;
    }
  }

  private template(definition: TemplateDefinition, type: string): void {
    const { name } = definition;
    const virtual = definition.virtual || (definition.kind === "frame" && definition.intrinsic);
    if (!virtual) this.problem(definition.at, `<${type}> outside a frame must be virtual`);
    else if (name === null) this.problem(definition.at, `Virtual <${type}> without a name`);
    else this.steps.push({ kind: "template", definition: { ...definition, name } });
  }

  private async resolve(path: string): Promise<string | null> {
    const top = path.slice(0, path.indexOf("/") + 1);
    if (top.toLowerCase() !== this.folder) return null;
    let listing = this.listings.get(top);
    if (listing === undefined) {
      listing = this.files.list(top).then((paths) => new Map(paths.map((stored) => [stored.toLowerCase(), stored])));
      this.listings.set(top, listing);
    }
    return (await listing).get(path.toLowerCase()) ?? null;
  }

  private problem(at: SourceLocation | null, message: string): void {
    if (at === null) this.problems.push({ message, file: this.entryPath, line: null });
    else this.problems.push({ message: `${at.file}:${at.line}: ${message}`, file: at.file, line: at.line });
  }
}

/**
 * The steps the loader performs for the XML file at `path` (relative to the
 * AddOns directory), in document order, with `<Include>` files expanded in
 * place. `<Include>` and `<Script file=>` paths are relative to the including
 * file and are looked up without regard to case, inside the folder `path`
 * starts with; a path that leaves it is not looked up. Files that cannot be read,
 * XML that is not well-formed and include cycles are reported in `problems`;
 * a file that fails to parse contributes no steps.
 */
export async function planXmlLoad(files: AddonFiles, path: string): Promise<LoadPlan> {
  const entry = normalize(path);
  const planner = new Planner(files, entry);
  await planner.xmlFile(entry, null, []);
  return { steps: planner.steps, problems: planner.problems, unrecognised: planner.unrecognised };
}
