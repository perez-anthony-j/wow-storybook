import {
  ADDON_FAKES_DIRECTORY,
  DEFAULT_SCREEN,
  SHIPPED_FAKES_DIRECTORY,
  STORY_DIRECTORY,
  STORY_FILE_SUFFIX,
  type AddonFiles,
  type LuaFunctionRef,
  type LuaRuntime,
  type LuaTableRef,
  type LuaValue,
  type PreviewResult,
} from "@wow-storybook/contracts";
import { PREVIEW_BOOTSTRAP_LUA } from "../binding/bootstrap.ts";
import { ErrorLog, NotModelledLog } from "../binding/errors.ts";
import { Clock } from "../binding/timers.ts";
import { WidgetBinding, isFunction } from "../binding/widgets.ts";
import { XmlLoader } from "../binding/xml.ts";
import { Font, FrameSystem, WidgetError, type ScreenSize, type TextMeasurer } from "../frames/index.ts";
import { planXmlLoad, type LoadPlan } from "../xml/index.ts";
import { AddonDirectory, TEXT_LOCALE, parseToc, tocList, type Toc } from "./toc.ts";

const ENABLED_FOR_ALL = 2;
const DISABLED = 0;

/** Length of the client frame `runPreview` runs after the story, in seconds. */
export const FIRST_FRAME_SECONDS = 0.02;

/** The client build `GetBuildInfo` reports. */
export interface ClientBuild {
  readonly version: string;
  readonly build: string;
  readonly date: string;
  readonly interfaceVersion: number;
}

export interface PreviewOptions {
  lua: LuaRuntime;
  files: AddonFiles;
  measurer: TextMeasurer;
  addon: string;
  story: string | null;
  screen?: ScreenSize;
  /** Without it `GetBuildInfo` returns empty strings and the TOC's interface version. */
  clientBuild?: ClientBuild;
}

/**
 * A loaded addon after its story and first frame. `printed` holds every line
 * passed to `print`, in order.
 */
export interface PreviewSession {
  readonly frames: FrameSystem;
  readonly printed: readonly string[];
  /** Runs one client frame `seconds` long: due timers, then `OnUpdate`. */
  advance(seconds: number): void;
  result(): PreviewResult;
}

type TocEntry =
  | { readonly kind: "lua"; readonly chunkName: string; readonly source: string }
  | { readonly kind: "xml"; readonly plan: LoadPlan }
  | { readonly kind: "missing"; readonly chunkName: string };

interface SourceFile {
  readonly path: string;
  readonly source: string;
}

function withoutByteOrderMark(files: AddonFiles): AddonFiles {
  return {
    list: (prefix) => files.list(prefix),
    readText: async (path) => (await files.readText(path))?.replace(/^\uFEFF/, "") ?? null,
  };
}

async function readSources(files: AddonFiles, paths: readonly string[]): Promise<SourceFile[]> {
  const sources = await Promise.all(paths.map((path) => files.readText(path)));
  return paths.flatMap((path, index) => {
    const source = sources[index];
    return source === null || source === undefined ? [] : [{ path, source }];
  });
}

async function readTocEntries(files: AddonFiles, directory: AddonDirectory, toc: Toc): Promise<TocEntry[]> {
  return Promise.all(
    toc.files.map(async (file): Promise<TocEntry> => {
      const chunkName = `${directory.addon}/${file}`;
      if (file.toLowerCase().endsWith(".xml")) return { kind: "xml", plan: await planXmlLoad(files, chunkName) };
      const path = directory.resolve(file);
      const source = path === null ? null : await files.readText(path);
      return source === null ? { kind: "missing", chunkName } : { kind: "lua", chunkName, source };
    }),
  );
}

/**
 * Loads `addon` the way the client does and runs its story: shipped fakes,
 * then `<addon>/stories/fakes/*.lua`, then the TOC's files with
 * `(addonName, namespace)` varargs, then saved variables, then
 * `ADDON_LOADED`, `PLAYER_LOGIN` and `PLAYER_ENTERING_WORLD`, then
 * `<addon>/stories/<story>.story.lua`, then one frame of
 * {@link FIRST_FRAME_SECONDS}.
 *
 * Fakes and the story see a global `Preview` table that exists only in the
 * preview:
 * - `Preview.SetSavedVariable(name, value)` seeds a saved variable the TOC
 *   declares; seeded values become globals after the addon's files run.
 * - `Preview.FireEvent(event, ...)` dispatches a game event to `OnEvent`.
 * - `Preview.RunSlashCommand("/cmd args")` runs a `SlashCmdList` handler.
 * - `Preview.Advance(seconds)` runs one client frame.
 *
 * Problems caused by the addon are recorded in the result. Throws only when
 * the addon has no readable TOC.
 */
export async function startPreview(options: PreviewOptions): Promise<PreviewSession> {
  const { addon, story } = options;
  const files = withoutByteOrderMark(options.files);
  const directory = await AddonDirectory.open(files, addon);
  const tocPath = directory.tocPath();
  const tocText = tocPath === null ? null : await files.readText(tocPath);
  if (tocPath === null || tocText === null) throw new Error(`No TOC file for addon "${addon}" under ${addon}/`);
  const toc = parseToc(tocPath, tocText);
  const shippedFakePaths = (await files.list(`${SHIPPED_FAKES_DIRECTORY}/`)).filter((path) => path.toLowerCase().endsWith(".lua")).sort();
  const storyChunkName = story === null ? null : `${addon}/${STORY_DIRECTORY}/${story}${STORY_FILE_SUFFIX}`;
  const storyPath = story === null ? null : directory.resolve(`${STORY_DIRECTORY}/${story}${STORY_FILE_SUFFIX}`);
  const [shippedFakes, addonFakes, entries, storySource] = await Promise.all([
    readSources(files, shippedFakePaths),
    readSources(files, directory.luaFilesUnder(ADDON_FAKES_DIRECTORY)),
    readTocEntries(files, directory, toc),
    storyPath === null ? null : files.readText(storyPath),
  ]);

  const session = new Session(options, toc);
  session.runFakes([...shippedFakes, ...addonFakes]);
  session.load(entries);
  session.login();
  if (storyChunkName !== null) session.runStory(storyChunkName, storySource);
  session.advance(FIRST_FRAME_SECONDS);
  return session;
}

/** {@link startPreview}, returning only the result. */
export async function runPreview(options: PreviewOptions): Promise<PreviewResult> {
  return (await startPreview(options)).result();
}

class Session implements PreviewSession {
  readonly frames: FrameSystem;
  readonly printed: string[] = [];
  private readonly lua: LuaRuntime;
  private readonly addon: string;
  private readonly story: string | null;
  private readonly toc: Toc;
  private readonly errors: ErrorLog;
  private readonly notModelled = new NotModelledLog();
  private readonly widgets: WidgetBinding;
  private readonly xml: XmlLoader;
  private readonly clock: Clock;
  private readonly findSlashCommand: LuaFunctionRef;
  private readonly previewTable: LuaTableRef;
  private readonly savedVariableNames: ReadonlySet<string>;
  private readonly savedVariables = new Map<string, LuaValue>();
  private loaded = false;

  constructor(options: PreviewOptions, toc: Toc) {
    const { lua, addon } = options;
    this.lua = lua;
    this.addon = addon;
    this.story = options.story;
    this.toc = toc;
    this.savedVariableNames = new Set([...tocList(toc, "SavedVariables"), ...tocList(toc, "SavedVariablesPerCharacter")]);
    this.frames = new FrameSystem(options.measurer, options.screen ?? DEFAULT_SCREEN);
    this.errors = new ErrorLog(lua);

    const output = lua.createFunction("print", (line) => {
      this.printed.push(String(line));
    });
    const report = lua.createFunction("errorhandler", (message, stack) => {
      this.errors.recordMessage(String(message), typeof stack === "string" ? stack : null);
    });
    const [findSlashCommand, callerStack] = lua.run(PREVIEW_BOOTSTRAP_LUA, "=preview", [output, report]).values;
    if (!isFunction(findSlashCommand) || !isFunction(callerStack)) throw new Error("preview bootstrap did not return its functions");
    this.findSlashCommand = findSlashCommand;
    this.widgets = new WidgetBinding(lua, this.frames, this.errors, () => String(lua.call(callerStack).values[0] ?? ""));
    this.xml = new XmlLoader(lua, this.widgets, this.errors, this.notModelled);
    this.clock = new Clock(lua, this.errors, this.widgets);
    this.clock.install();
    this.installGlobals(options.clientBuild);
    this.previewTable = this.createPreviewTable();
  }

  advance(seconds: number): void {
    this.clock.advance(seconds);
  }

  result(): PreviewResult {
    return { addon: this.addon, story: this.story, snapshot: this.frames.snapshot(), errors: [...this.errors.records], notModelled: this.notModelled.records };
  }

  runFakes(fakes: readonly SourceFile[]): void {
    this.lua.setGlobal("Preview", this.previewTable);
    for (const fake of fakes) this.errors.run("load", fake.source, fake.path);
    this.lua.setGlobal("Preview", null);
  }

  load(entries: readonly TocEntry[]): void {
    for (const { line, message } of this.toc.problems) {
      this.errors.record({ message: `${this.toc.path}:${line}: ${message}`, file: this.toc.path, line, call: null, stack: null }, "load");
    }
    const namespace = this.lua.createTable();
    for (const entry of entries) {
      if (entry.kind === "lua") this.errors.run("load", entry.source, entry.chunkName, [this.addon, namespace]);
      else if (entry.kind === "xml") this.xml.run(entry.plan, [this.addon, namespace]);
      else this.errors.record({ message: `Couldn't open ${entry.chunkName}`, file: entry.chunkName, line: null, call: null, stack: null }, "load");
    }
    for (const [name, value] of this.savedVariables) this.lua.setGlobal(name, value);
    this.loaded = true;
  }

  login(): void {
    this.widgets.fireEvent("ADDON_LOADED", [this.addon]);
    this.widgets.fireEvent("PLAYER_LOGIN", []);
    this.widgets.fireEvent("PLAYER_ENTERING_WORLD", [true, false]);
  }

  runStory(chunkName: string, source: string | null): void {
    if (source === null) {
      this.errors.record({ message: `Story not found: ${chunkName}`, file: null, line: null, call: null, stack: null }, "story");
      return;
    }
    this.lua.setGlobal("Preview", this.previewTable);
    this.errors.run("story", source, chunkName);
    this.lua.setGlobal("Preview", null);
  }

  private isThisAddon(name: LuaValue | undefined): boolean {
    return name === 1 || (typeof name === "string" && name.toLowerCase() === this.addon.toLowerCase());
  }

  private installGlobals(clientBuild: ClientBuild | undefined): void {
    const { lua, frames, widgets, toc } = this;
    lua.setGlobal("CreateFrame", lua.createFunction("CreateFrame", (frameType, name, parent, template) => this.xml.createFrame(frameType, name, parent, template)));
    lua.setGlobal("UIParent", widgets.tableOf(frames.UIParent));
    const worldFrame = frames.CreateFrame("Frame", "WorldFrame");
    worldFrame.SetAllPoints();
    widgets.tableOf(worldFrame);
    lua.setGlobal("GetLocale", lua.createFunction("GetLocale", () => TEXT_LOCALE));
    lua.setGlobal("InCombatLockdown", lua.createFunction("InCombatLockdown", () => false));
    const tocInterface = Number.parseInt(toc.metadata.get("interface") ?? "", 10);
    const interfaceVersion = clientBuild?.interfaceVersion ?? (Number.isNaN(tocInterface) ? null : tocInterface);
    lua.setGlobal("GetBuildInfo", lua.createFunction("GetBuildInfo", () => [clientBuild?.version ?? "", clientBuild?.build ?? "", clientBuild?.date ?? "", interfaceVersion]));
    lua.setGlobal("CreateFont", lua.createFunction("CreateFont", (name) => {
      if (typeof name !== "string") throw new WidgetError('Usage: CreateFont("name")');
      return widgets.tableOf(new Font(frames, name));
    }));
    this.installInputGlobals();
    this.installAddOns();
  }

  private installInputGlobals(): void {
    const { lua, frames, widgets } = this;
    lua.setGlobal("GetCursorPosition", lua.createFunction("GetCursorPosition", () => {
      const { x, y } = frames.input.cursor();
      const scale = frames.UIParent.GetEffectiveScale();
      return [x * scale, y * scale];
    }));
    lua.setGlobal("IsMouseButtonDown", lua.createFunction("IsMouseButtonDown", (button) => frames.input.isButtonDown(typeof button === "string" ? button : null)));
    lua.setGlobal("GetMouseFoci", lua.createFunction("GetMouseFoci", () => {
      const foci = lua.createTable();
      const hovered = frames.input.hoveredFrame;
      if (hovered !== null) lua.setField(foci, 1, widgets.tableOf(hovered));
      return foci;
    }));
    lua.setGlobal("GetCurrentKeyBoardFocus", lua.createFunction("GetCurrentKeyBoardFocus", () => {
      const focused = frames.input.focused;
      return focused === null ? null : widgets.tableOf(focused);
    }));
  }

  private installAddOns(): void {
    const { lua, toc, addon } = this;
    const getMetadata = lua.createFunction("GetAddOnMetadata", (name, field) => {
      if (typeof field !== "string") throw new Error("Usage: C_AddOns.GetAddOnMetadata(name, variable)");
      return this.isThisAddon(name) ? (toc.metadata.get(field.toLowerCase()) ?? null) : null;
    });
    lua.setGlobal("GetAddOnMetadata", getMetadata);
    const addOns = lua.createTable();
    lua.setField(addOns, "GetAddOnMetadata", getMetadata);
    lua.setField(addOns, "IsAddOnLoaded", lua.createFunction("IsAddOnLoaded", (name) => [this.isThisAddon(name), this.isThisAddon(name) && this.loaded]));
    lua.setField(addOns, "GetNumAddOns", lua.createFunction("GetNumAddOns", () => 1));
    lua.setField(addOns, "DoesAddOnExist", lua.createFunction("DoesAddOnExist", (name) => this.isThisAddon(name)));
    lua.setField(addOns, "GetAddOnName", lua.createFunction("GetAddOnName", (indexOrName) => (this.isThisAddon(indexOrName) ? addon : null)));
    lua.setField(addOns, "GetAddOnInfo", lua.createFunction("GetAddOnInfo", (indexOrName) => {
      if (!this.isThisAddon(indexOrName)) return;
      return [addon, toc.metadata.get("title") ?? addon, toc.metadata.get("notes") ?? "", true, null, "INSECURE"];
    }));
    lua.setField(addOns, "GetAddOnEnableState", lua.createFunction("GetAddOnEnableState", (name) => (this.isThisAddon(name) ? ENABLED_FOR_ALL : DISABLED)));
    lua.setField(addOns, "IsAddOnLoadOnDemand", lua.createFunction("IsAddOnLoadOnDemand", (name) => this.isThisAddon(name) && toc.metadata.get("loadondemand") === "1"));
    lua.setGlobal("C_AddOns", addOns);
  }

  private createPreviewTable(): LuaTableRef {
    const { lua } = this;
    const table = lua.createTable();
    lua.setField(table, "SetSavedVariable", lua.createFunction("SetSavedVariable", (name, value) => {
      if (typeof name !== "string" || !this.savedVariableNames.has(name)) {
        throw new Error(`Preview.SetSavedVariable(): ${String(name)} is not a saved variable in ${this.toc.path}`);
      }
      this.savedVariables.set(name, value ?? null);
    }));
    lua.setField(table, "FireEvent", lua.createFunction("FireEvent", (event, ...args) => {
      if (typeof event !== "string") throw new Error("Usage: Preview.FireEvent(event, ...)");
      this.widgets.fireEvent(event, args);
    }));
    lua.setField(table, "RunSlashCommand", lua.createFunction("RunSlashCommand", (line) => this.runSlashCommand(line)));
    lua.setField(table, "Advance", lua.createFunction("Advance", (seconds) => {
      if (typeof seconds !== "number" || seconds < 0) throw new Error("Usage: Preview.Advance(seconds)");
      this.clock.advance(seconds);
    }));
    return table;
  }

  private runSlashCommand(line: LuaValue | undefined): void {
    const match = typeof line === "string" ? /^\s*(\/\S+)\s*(.*)$/s.exec(line) : null;
    if (match === null) throw new Error('Usage: Preview.RunSlashCommand("/command [arguments]")');
    const [, command = "", message = ""] = match;
    const handler = this.lua.call(this.findSlashCommand, [command.toLowerCase()]).values[0];
    if (!isFunction(handler)) throw new Error(`Preview.RunSlashCommand(): no handler is registered for ${command}`);
    this.errors.call(this.errors.phase, handler, [message]);
  }
}
