import {
  ADDON_FAKES_DIRECTORY,
  DEFAULT_SCREEN,
  SHIPPED_FAKES_DIRECTORY,
  STORY_DIRECTORY,
  STORY_FILE_SUFFIX,
  type AddonFiles,
  type ApiDocs,
  type Atlases,
  type LuaFunctionRef,
  type LuaRuntime,
  type LuaTableRef,
  type LuaValue,
  type NodeOwner,
  type PreviewResult,
} from "@wow-storybook/contracts";
import { PREVIEW_BOOTSTRAP_LUA } from "../binding/bootstrap.ts";
import { ErrorLog, NotModelledLog, isClientFile } from "../binding/errors.ts";
import { Ownership } from "../binding/ownership.ts";
import { Clock } from "../binding/timers.ts";
import { WidgetBinding, isFunction } from "../binding/widgets.ts";
import { XmlLoader } from "../binding/xml.ts";
import { Button, CLIENT_OWNER, Font, Frame, FrameSystem, WidgetError, type ScreenSize, type TextMeasurer } from "../frames/index.ts";
import { planXmlLoad, type LoadPlan } from "../xml/index.ts";
import { apiStubSource } from "./stubs.ts";
import { clientLoadOrder, dependencyLoadOrder, openAddon, type AddonProblem, type FoundAddon } from "./addons.ts";
import { AddonDirectory, TEXT_LOCALE, parseToc, tocList, type Toc } from "./toc.ts";

const ENABLED_FOR_ALL = 2;
const DISABLED = 0;
const FRAMEXML_STAND_INS = `${SHIPPED_FAKES_DIRECTORY}/FrameXML/`;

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
  /** The client's API documentation; with it the preview defines a stub for each documented function nothing else defines (see {@link apiStubSource}). */
  apiDocs?: ApiDocs;
  /** The client's global strings by name; each becomes a global before the shipped fakes run, unless the engine already defines that name. */
  globalStrings?: Readonly<Record<string, string>>;
  /** The client's UI colours, which `C_UIColor.GetColors` returns. */
  uiColors?: readonly UiColor[];
  /** The client's atlases by lower-case name; with them `SetAtlas` draws from the atlas sheet and `C_Texture.GetAtlasInfo` returns the client's values. */
  atlases?: Atlases;
}

/** One of the client's UI colours: the global name the client gives it and its components. */
export interface UiColor {
  readonly baseTag: string;
  readonly color: { readonly r: number; readonly g: number; readonly b: number; readonly a: number };
}

const UI_COLORS_LUA = `
local colors = ...
C_UIColor = C_UIColor or {}
function C_UIColor.GetColors()
  local list = {}
  for index, entry in ipairs(colors) do
    list[index] = { baseTag = entry.baseTag, color = CreateColor(entry.r, entry.g, entry.b, entry.a) }
  end
  return list
end
`;

const ATLAS_INFO_LUA = `
local lookup = ...
C_Texture = C_Texture or {}
function C_Texture.GetAtlasInfo(atlas)
  local file, width, height, rawWidth, rawHeight, left, right, top, bottom, tilesHorizontally, tilesVertically = lookup(atlas)
  if file == nil then return nil end
  return {
    elementName = atlas,
    width = width,
    height = height,
    rawSize = CreateVector2D(rawWidth, rawHeight),
    leftTexCoord = left,
    rightTexCoord = right,
    topTexCoord = top,
    bottomTexCoord = bottom,
    tilesHorizontally = tilesHorizontally,
    tilesVertically = tilesVertically,
    file = file,
  }
end
`;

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

interface AddonLoad {
  readonly name: string;
  readonly folder: string;
  readonly toc: Toc;
  readonly entries: readonly TocEntry[];
}

interface KnownAddon {
  readonly name: string;
  readonly toc: Toc;
  readonly client: boolean;
  readonly owner: NodeOwner;
  loaded: boolean;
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

async function readAddon(files: AddonFiles, addon: FoundAddon): Promise<AddonLoad> {
  return { name: addon.name, folder: addon.directory.addon, toc: addon.toc, entries: await readTocEntries(files, addon.directory, addon.toc) };
}

/**
 * Loads `addon` the way the client does and runs its story: the global
 * strings when `globalStrings` is given, so that everything after sees them
 * as it would in the client, then the shipped fakes in path order, then the
 * shipped stand-ins for the client's FrameXML under `__fakes__/FrameXML/`
 * in path order unless `files` holds client addons, then
 * `C_UIColor.GetColors` when `uiColors` is given, then
 * `C_Texture.GetAtlasInfo` when `atlases` is given, then stubs for the
 * documented API when `apiDocs` is given, then the
 * client's own addons when `files` holds them (see
 * {@link clientLoadOrder}), then `<addon>/stories/fakes/*.lua`, then the
 * addons the TOC depends on, then the TOC's files with
 * `(addonName, namespace)` varargs, then saved variables, then
 * `ADDON_LOADED`, `PLAYER_LOGIN` and `PLAYER_ENTERING_WORLD`, then
 * `<addon>/stories/<story>.story.lua`, then one frame of
 * {@link FIRST_FRAME_SECONDS}.
 *
 * Each client addon and dependency runs its files with its own name and
 * namespace and gets `ADDON_LOADED` right after. Dependencies are folders
 * beside `addon` named by its `Dependencies`, `RequiredDeps` and
 * `OptionalDeps` fields, loaded recursively, dependencies first, each
 * once; a name starting with `Blizzard_` is taken as the client's and is
 * never looked for beside the addon. When a required dependency is missing
 * the addon's files do not run and the problem is recorded.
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
  const client = await clientLoadOrder(files);
  const clientNames = new Set(client.addons.map((found) => found.name.toLowerCase()));
  const parent = addon.slice(0, addon.lastIndexOf("/") + 1);
  const dependencies = await dependencyLoadOrder(toc, addon.slice(parent.length), async (name) =>
    clientNames.has(name.toLowerCase()) || name.toLowerCase().startsWith("blizzard_") ? "loaded" : openAddon(files, `${parent}${name}`),
  );
  const shippedLua = (await files.list(`${SHIPPED_FAKES_DIRECTORY}/`)).filter((path) => path.toLowerCase().endsWith(".lua")).sort();
  const standIns = shippedLua.filter((path) => path.startsWith(FRAMEXML_STAND_INS));
  const shippedFakePaths = [...shippedLua.filter((path) => !path.startsWith(FRAMEXML_STAND_INS)), ...(client.addons.length > 0 ? [] : standIns)];
  const storyChunkName = story === null ? null : `${addon}/${STORY_DIRECTORY}/${story}${STORY_FILE_SUFFIX}`;
  const storyPath = story === null ? null : directory.resolve(`${STORY_DIRECTORY}/${story}${STORY_FILE_SUFFIX}`);
  const [shippedFakes, addonFakes, clientAddons, dependencyAddons, entries, storySource] = await Promise.all([
    readSources(files, shippedFakePaths),
    readSources(files, directory.luaFilesUnder(ADDON_FAKES_DIRECTORY)),
    Promise.all(client.addons.map((found) => readAddon(files, found))),
    Promise.all(dependencies.addons.map((found) => readAddon(files, found))),
    readTocEntries(files, directory, toc),
    storyPath === null ? null : files.readText(storyPath),
  ]);

  const session = new Session(options, toc);
  if (options.globalStrings !== undefined) session.defineGlobalStrings(options.globalStrings);
  session.runFakes(shippedFakes);
  if (options.uiColors !== undefined) session.installUiColors(options.uiColors);
  if (options.atlases !== undefined) session.installAtlasInfo();
  if (options.apiDocs !== undefined) session.installStubs(options.apiDocs);
  if (clientAddons.length > 0) session.loadClient(client.problems, clientAddons);
  session.runFakes(addonFakes);
  session.loadDependencies(dependencies.problems, dependencyAddons);
  if (dependencies.satisfied) session.load(entries);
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
  private readonly capturedPrint: LuaFunctionRef;
  private readonly main: KnownAddon;
  private readonly userAddons: KnownAddon[];
  private readonly clientAddons = new Map<string, KnownAddon>();
  private readonly ownership: Ownership;
  private clientLoaded = false;

  constructor(options: PreviewOptions, toc: Toc) {
    const { lua, addon } = options;
    this.lua = lua;
    this.addon = addon;
    this.story = options.story;
    this.toc = toc;
    this.savedVariableNames = new Set([...tocList(toc, "SavedVariables"), ...tocList(toc, "SavedVariablesPerCharacter")]);
    const { atlases } = options;
    this.frames = new FrameSystem(options.measurer, options.screen ?? DEFAULT_SCREEN, {
      textureInfo: () => null,
      atlas: (name) => atlases?.[name.toLowerCase()] ?? null,
    });
    this.errors = new ErrorLog(lua);

    const output = lua.createFunction("print", (line) => {
      this.printed.push(String(line));
    });
    const report = lua.createFunction("errorhandler", (message, stack) => {
      this.errors.recordMessage(String(message), typeof stack === "string" ? stack : null);
    });
    const [findSlashCommand, callerStack, capturedPrint, callerFiles] = lua.run(PREVIEW_BOOTSTRAP_LUA, "=preview", [output, report]).values;
    if (!isFunction(findSlashCommand) || !isFunction(callerStack) || !isFunction(capturedPrint) || !isFunction(callerFiles)) {
      throw new Error("preview bootstrap did not return its functions");
    }
    this.findSlashCommand = findSlashCommand;
    this.capturedPrint = capturedPrint;
    this.ownership = new Ownership(() => {
      const files = String(lua.call(callerFiles).values[0] ?? "");
      return files === "" ? [] : files.split("\n").map((file) => this.errors.resolveFile(file));
    }, addon);
    this.frames.owners = this.ownership;
    this.main = { name: addon, toc, client: false, owner: { kind: "addon", addon }, loaded: false };
    this.userAddons = [this.main];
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
    const notModelled = this.notModelled.records;
    const fromClient = (file: string | null) => file !== null && isClientFile(file);
    const result = {
      addon: this.addon,
      story: this.story,
      snapshot: this.frames.snapshot(),
      errors: [...this.errors.records],
      notModelled: notModelled.filter((entry) => !fromClient(entry.file)),
    };
    if (!this.clientLoaded) return result;
    const client = {
      addons: [...this.clientAddons.values()].map((known) => known.name),
      errors: [...this.errors.clientRecords],
      notModelled: notModelled.filter((entry) => fromClient(entry.file)),
    };
    return { ...result, client };
  }

  defineGlobalStrings(strings: Readonly<Record<string, string>>): void {
    for (const [name, text] of Object.entries(strings)) if (this.lua.getGlobal(name) === null) this.lua.setGlobal(name, text);
  }

  installUiColors(colors: readonly UiColor[]): void {
    const { lua } = this;
    const list = lua.createTable();
    colors.forEach(({ baseTag, color }, index) => {
      const entry = lua.createTable();
      lua.setField(entry, "baseTag", baseTag);
      for (const component of ["r", "g", "b", "a"] as const) lua.setField(entry, component, color[component]);
      lua.setField(list, index + 1, entry);
    });
    const { error } = lua.run(UI_COLORS_LUA, "=ui colors", [list]);
    if (error !== null) throw new Error(`UI colours did not load: ${error.message}`);
  }

  /** Replaces `C_Texture.GetAtlasInfo` with one that answers from the client's atlases and returns nil for a name they do not hold. */
  installAtlasInfo(): void {
    const { lua, frames } = this;
    const lookup = lua.createFunction("lookup", (name) => {
      const atlas = typeof name === "string" ? frames.textures.atlas(name) : null;
      if (atlas === null) return null;
      const { file, width, height, rawWidth, rawHeight, left, right, top, bottom, sheetWidth, sheetHeight, tilesHorizontally, tilesVertically } = atlas;
      return [file, width, height, rawWidth, rawHeight, left / sheetWidth, right / sheetWidth, top / sheetHeight, bottom / sheetHeight, tilesHorizontally, tilesVertically];
    });
    const { error } = lua.run(ATLAS_INFO_LUA, "=atlas info", [lookup]);
    if (error !== null) throw new Error(`Atlas info did not load: ${error.message}`);
  }

  runFakes(fakes: readonly SourceFile[]): void {
    this.lua.setGlobal("Preview", this.previewTable);
    for (const fake of fakes) this.errors.run("load", fake.source, fake.path);
    this.lua.setGlobal("Preview", null);
  }

  /**
   * Runs {@link apiStubSource}, recording each stub call from Lua code as
   * not modelled at its caller's file and line, except calls from the
   * shipped fakes.
   */
  installStubs(docs: ApiDocs): void {
    const note = this.lua.createFunction("note", (name, stack) => {
      const at = this.errors.locate(String(stack));
      if (at !== null && !at.file.startsWith(`${SHIPPED_FAKES_DIRECTORY}/`)) this.notModelled.record(String(name), at.file, at.line);
    });
    const { error } = this.lua.run(apiStubSource(docs), "=api stubs", [note]);
    if (error !== null) throw new Error(`API stubs did not load: ${error.message}`);
  }

  /**
   * Loads the client's addons with every error filed as the client's, then
   * points the client's print handler, when it installs one, back at the
   * preview's capture.
   */
  loadClient(problems: readonly AddonProblem[], addons: readonly AddonLoad[]): void {
    this.clientLoaded = true;
    this.ownership.during(CLIENT_OWNER, () => this.errors.duringClient(() => {
      this.recordProblems(problems);
      for (const load of addons) {
        const known: KnownAddon = { name: load.name, toc: load.toc, client: true, owner: CLIENT_OWNER, loaded: false };
        this.clientAddons.set(load.name.toLowerCase(), known);
        this.runAddon(known, load.entries);
      }
      const setPrintHandler = this.lua.getGlobal("setprinthandler");
      if (isFunction(setPrintHandler)) this.errors.call("load", setPrintHandler, [this.capturedPrint]);
    }));
  }

  loadDependencies(problems: readonly AddonProblem[], addons: readonly AddonLoad[]): void {
    this.recordProblems(problems);
    for (const load of addons) {
      const known: KnownAddon = { name: load.name, toc: load.toc, client: false, owner: { kind: "dependency", addon: load.name }, loaded: false };
      this.userAddons.push(known);
      this.ownership.addFolder(load.folder, known.owner);
      this.runAddon(known, load.entries);
    }
  }

  load(entries: readonly TocEntry[]): void {
    this.runTocEntries(this.main, entries);
    for (const [name, value] of this.savedVariables) this.lua.setGlobal(name, value);
    this.main.loaded = true;
  }

  login(): void {
    if (this.main.loaded) this.widgets.fireEvent("ADDON_LOADED", [this.addon]);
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

  private recordProblems(problems: readonly AddonProblem[]): void {
    for (const { message, file } of problems) this.errors.record({ message, file, line: null, call: null, stack: null }, "load");
  }

  private runAddon(known: KnownAddon, entries: readonly TocEntry[]): void {
    this.runTocEntries(known, entries);
    known.loaded = true;
    this.widgets.fireEvent("ADDON_LOADED", [known.name]);
  }

  private runTocEntries(known: KnownAddon, entries: readonly TocEntry[]): void {
    const { toc, name } = known;
    for (const { line, message } of toc.problems) {
      this.errors.record({ message: `${toc.path}:${line}: ${message}`, file: toc.path, line, call: null, stack: null }, "load");
    }
    const namespace = this.lua.createTable();
    this.ownership.during(known.owner, () => {
      for (const entry of entries) {
        if (entry.kind === "lua") this.errors.run("load", entry.source, entry.chunkName, [name, namespace]);
        else if (entry.kind === "xml") this.xml.run(entry.plan, [name, namespace]);
        else this.errors.record({ message: `Couldn't open ${entry.chunkName}`, file: entry.chunkName, line: null, call: null, stack: null }, "load");
      }
    });
  }

  /** The addon named `name` or, for a number, the user addon at that 1-based index: the previewed addon, then its dependencies. */
  private known(name: LuaValue | undefined): KnownAddon | null {
    if (typeof name === "number") return this.userAddons[name - 1] ?? null;
    if (typeof name !== "string") return null;
    const lower = name.toLowerCase();
    return this.userAddons.find((known) => known.name.toLowerCase() === lower) ?? this.clientAddons.get(lower) ?? null;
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
    const widget = lua.createTable();
    lua.setField(widget, "IsWidget", lua.createFunction("IsWidget", (value) => widgets.isWidget(value)));
    lua.setField(widget, "IsFrameWidget", lua.createFunction("IsFrameWidget", (value) => (widgets.regionOf(value)?.asFrame() ?? null) !== null));
    lua.setGlobal("C_Widget", widget);
    lua.setGlobal("GetFrameMetatable", lua.createFunction("GetFrameMetatable", () => widgets.metatableOf(Frame)));
    lua.setGlobal("GetButtonMetatable", lua.createFunction("GetButtonMetatable", () => widgets.metatableOf(Button)));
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
    const { lua } = this;
    const getMetadata = lua.createFunction("GetAddOnMetadata", (name, field) => {
      if (typeof field !== "string") throw new Error("Usage: C_AddOns.GetAddOnMetadata(name, variable)");
      return this.known(name)?.toc.metadata.get(field.toLowerCase()) ?? null;
    });
    lua.setGlobal("GetAddOnMetadata", getMetadata);
    const addOns = lua.createTable();
    lua.setField(addOns, "GetAddOnMetadata", getMetadata);
    lua.setField(addOns, "IsAddOnLoaded", lua.createFunction("IsAddOnLoaded", (name) => {
      const known = this.known(name);
      return [known !== null, known?.loaded ?? false];
    }));
    lua.setField(addOns, "GetNumAddOns", lua.createFunction("GetNumAddOns", () => this.userAddons.length));
    lua.setField(addOns, "DoesAddOnExist", lua.createFunction("DoesAddOnExist", (name) => this.known(name) !== null));
    lua.setField(addOns, "GetAddOnName", lua.createFunction("GetAddOnName", (indexOrName) => this.known(indexOrName)?.name ?? null));
    lua.setField(addOns, "GetAddOnInfo", lua.createFunction("GetAddOnInfo", (indexOrName) => {
      const known = this.known(indexOrName);
      if (known === null) return;
      const { name, toc, client } = known;
      return [name, toc.metadata.get("title") ?? name, toc.metadata.get("notes") ?? "", true, null, client ? "SECURE" : "INSECURE"];
    }));
    lua.setField(addOns, "GetAddOnEnableState", lua.createFunction("GetAddOnEnableState", (name) => (this.known(name) === null ? DISABLED : ENABLED_FOR_ALL)));
    lua.setField(addOns, "IsAddOnLoadOnDemand", lua.createFunction("IsAddOnLoadOnDemand", (name) => this.known(name)?.toc.metadata.get("loadondemand") === "1"));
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
