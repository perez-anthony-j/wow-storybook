import type { LuaFunctionRef, LuaRuntime, LuaTableRef, LuaValue } from "@wow-storybook/contracts";
import {
  Font,
  FontString,
  Frame,
  Region,
  Slider,
  StatusBar,
  Texture,
  TextureBase,
  UnknownFrameTypeError,
  WidgetError,
  type AnimationGroup,
  type FrameSystem,
  type LayeredRegion,
} from "../frames/index.ts";
import {
  TemplateRegistry,
  type AnchorDefinition,
  type AnimationDefinition,
  type AnimationGroupDefinition,
  type AnimationValues,
  type ColorDefinition,
  type FontDefinition,
  type FontFamilyDefinition,
  type FontStringDefinition,
  type FrameDefinition,
  type KeyValueDefinition,
  type LoadPlan,
  type ObjectDefinition,
  type RegionDefinition,
  type ScriptAction,
  type ScriptDefinition,
  type ShadowDefinition,
  type SourceLocation,
  type TextureDefinition,
} from "../xml/index.ts";
import { isClientFile, type ErrorLog, type NotModelledLog } from "./errors.ts";
import { isFunction, isTable, type ScriptObject, type WidgetBinding } from "./widgets.ts";

const XML_HELPERS_LUA = `
local G, pairs, type, select = _G, pairs, type, select

local function mixin(object, name)
  local source = G[name]
  if type(source) ~= "table" then
    return false
  end
  for key, value in pairs(source) do
    object[key] = value
  end
  return true
end

local function append(parent, key, value)
  local list = parent[key]
  if list == nil then
    list = {}
    parent[key] = list
  end
  list[#list + 1] = value
end

local function chain(...)
  local handlers, count = { ... }, select("#", ...)
  return function(...)
    for index = 1, count do
      handlers[index](...)
    end
  end
end

local function method(name, at)
  return function(self, ...)
    local handler = self[name]
    if handler == nil then
      error(at .. ": attempt to call method '" .. name .. "' (a nil value)", 0)
    end
    return handler(self, ...)
  end
end

return mixin, append, chain, method
`;

const HANDLER_PARAMETERS: ReadonlyMap<string, string> = new Map([
  ["OnLoad", ""],
  ["OnShow", ""],
  ["OnHide", ""],
  ["OnEnable", ""],
  ["OnDisable", ""],
  ["OnEvent", "event, ..."],
  ["OnUpdate", "elapsed"],
  ["OnSizeChanged", "width, height"],
  ["OnEnter", "motion"],
  ["OnLeave", "motion"],
  ["OnMouseDown", "button"],
  ["OnMouseUp", "button, upInside"],
  ["OnMouseWheel", "delta"],
  ["OnDragStart", "button"],
  ["OnDragStop", ""],
  ["OnReceiveDrag", ""],
  ["OnKeyDown", "key"],
  ["OnKeyUp", "key"],
  ["OnChar", "text"],
  ["OnAttributeChanged", "name, value"],
  ["OnClick", "button, down"],
  ["PreClick", "button, down"],
  ["PostClick", "button, down"],
  ["OnDoubleClick", "button"],
  ["OnValueChanged", "value, userInput"],
  ["OnMinMaxChanged", "min, max"],
  ["OnTextChanged", "userInput"],
  ["OnEnterPressed", ""],
  ["OnEscapePressed", ""],
  ["OnTabPressed", ""],
  ["OnSpacePressed", ""],
  ["OnArrowPressed", "key"],
  ["OnEditFocusGained", ""],
  ["OnEditFocusLost", ""],
  ["OnCursorChanged", "x, y, width, height"],
  ["OnVerticalScroll", "offset"],
  ["OnHorizontalScroll", "offset"],
  ["OnScrollRangeChanged", "xrange, yrange"],
  ["OnHyperlinkClick", "link, text, button, region, left, bottom, width, height"],
  ["OnHyperlinkEnter", "link, text, region, left, bottom, width, height"],
  ["OnHyperlinkLeave", ""],
  ["OnGamePadButtonDown", "button"],
  ["OnGamePadButtonUp", "button"],
  ["OnGamePadStick", "stick, x, y, len"],
]);

const PROPERTY_METHODS: ReadonlyMap<string, string> = new Map([
  ["alpha", "SetAlpha"],
  ["scale", "SetScale"],
  ["ignoreParentAlpha", "SetIgnoreParentAlpha"],
  ["ignoreParentScale", "SetIgnoreParentScale"],
  ["id", "SetID"],
  ["frameStrata", "SetFrameStrata"],
  ["frameLevel", "SetFrameLevel"],
  ["drawLayer", "SetDrawLayer"],
  ["useParentLevel", "SetUsingParentLevel"],
  ["fixedFrameStrata", "SetFixedFrameStrata"],
  ["fixedFrameLevel", "SetFixedFrameLevel"],
  ["toplevel", "SetToplevel"],
  ["enableMouse", "EnableMouse"],
  ["enableMouseClicks", "SetMouseClickEnabled"],
  ["enableMouseMotion", "SetMouseMotionEnabled"],
  ["enableKeyboard", "EnableKeyboard"],
  ["propagateMouseInput", "SetPropagateMouseInput"],
  ["movable", "SetMovable"],
  ["resizable", "SetResizable"],
  ["clampedToScreen", "SetClampedToScreen"],
  ["clipChildren", "SetClipsChildren"],
  ["flattenRenderLayers", "SetFlattensRenderLayers"],
  ["dontSavePosition", "SetDontSavePosition"],
  ["motionScriptsWhileDisabled", "SetMotionScriptsWhileDisabled"],
  ["hyperlinksEnabled", "SetHyperlinksEnabled"],
  ["autoFocus", "SetAutoFocus"],
  ["multiLine", "SetMultiLine"],
  ["numeric", "SetNumeric"],
  ["password", "SetPassword"],
  ["letters", "SetMaxLetters"],
  ["historyLines", "SetHistoryLines"],
  ["orientation", "SetOrientation"],
  ["valueStep", "SetValueStep"],
  ["obeyStepOnDrag", "SetObeyStepOnDrag"],
  ["reverseFill", "SetReverseFill"],
  ["reverse", "SetReverse"],
  ["drawSwipe", "SetDrawSwipe"],
  ["drawEdge", "SetDrawEdge"],
  ["drawBling", "SetDrawBling"],
  ["hideCountdownNumbers", "SetHideCountdownNumbers"],
  ["alphaMode", "SetBlendMode"],
  ["horizTile", "SetHorizTile"],
  ["vertTile", "SetVertTile"],
  ["desaturated", "SetDesaturated"],
  ["snapToPixelGrid", "SetSnapToPixelGrid"],
  ["texelSnappingBias", "SetTexelSnappingBias"],
  ["rotation", "SetRotation"],
  ["thickness", "SetThickness"],
  ["justifyH", "SetJustifyH"],
  ["justifyV", "SetJustifyV"],
  ["maxLines", "SetMaxLines"],
  ["wordwrap", "SetWordWrap"],
  ["nonspacewrap", "SetNonSpaceWrap"],
  ["indented", "SetIndentedWordWrap"],
  ["spacing", "SetSpacing"],
]);

const SEPARATELY_APPLIED = new Set([
  "parent",
  "parentKey",
  "parentArray",
  "hidden",
  "setAllPoints",
  "text",
  "atlas",
  "useAtlasSize",
  "file",
  "hWrapMode",
  "vWrapMode",
  "minValue",
  "maxValue",
  "defaultValue",
  "registerForClicks",
  "registerForDrag",
  "font",
  "outline",
  "monochrome",
]);

const TEXTURE_SLOTS: ReadonlyMap<string, readonly [method: string, layer: string]> = new Map([
  ["NormalTexture", ["SetNormalTexture", "ARTWORK"]],
  ["PushedTexture", ["SetPushedTexture", "ARTWORK"]],
  ["DisabledTexture", ["SetDisabledTexture", "ARTWORK"]],
  ["HighlightTexture", ["SetHighlightTexture", "HIGHLIGHT"]],
  ["CheckedTexture", ["SetCheckedTexture", "ARTWORK"]],
  ["DisabledCheckedTexture", ["SetDisabledCheckedTexture", "ARTWORK"]],
]);

const SLOT_METHODS: ReadonlyMap<string, string> = new Map([
  ["ButtonText", "SetFontString"],
  ["NormalFont", "SetNormalFontObject"],
  ["HighlightFont", "SetHighlightFontObject"],
  ["DisabledFont", "SetDisabledFontObject"],
  ["BarColor", "SetStatusBarColor"],
  ["HitRectInsets", "SetHitRectInsets"],
  ["TextInsets", "SetTextInsets"],
  ["PushedTextOffset", "SetPushedTextOffset"],
  ["ScrollChild", "SetScrollChild"],
]);

const ANIMATION_METHODS: ReadonlyArray<readonly [method: string, attributes: ReadonlyArray<keyof AnimationValues>, fallback: number]> = [
  ["SetDuration", ["duration"], 0],
  ["SetOrder", ["order"], 0],
  ["SetStartDelay", ["startDelay"], 0],
  ["SetEndDelay", ["endDelay"], 0],
  ["SetFromAlpha", ["fromAlpha"], 0],
  ["SetToAlpha", ["toAlpha"], 0],
  ["SetOffset", ["offsetX", "offsetY"], 0],
  ["SetOffset", ["offsetU", "offsetV"], 0],
  ["SetScale", ["scaleX", "scaleY"], 1],
  ["SetScaleFrom", ["fromScaleX", "fromScaleY"], 1],
  ["SetScaleTo", ["toScaleX", "toScaleY"], 1],
  ["SetDegrees", ["degrees"], 0],
  ["SetRadians", ["radians"], 0],
  ["SetFlipBookRows", ["flipBookRows"], 0],
  ["SetFlipBookColumns", ["flipBookColumns"], 0],
  ["SetFlipBookFrames", ["flipBookFrames"], 0],
  ["SetFlipBookFrameWidth", ["flipBookFrameWidth"], 0],
  ["SetFlipBookFrameHeight", ["flipBookFrameHeight"], 0],
];

const OUTLINES: ReadonlyMap<string, string> = new Map([
  ["NONE", ""],
  ["NORMAL", "OUTLINE"],
  ["THICK", "THICKOUTLINE"],
]);

function label(definition: ObjectDefinition): string {
  return definition.name === null ? `<${definition.type}>` : `<${definition.type} name="${definition.name}">`;
}

function fontFlags(outline: string | undefined, monochrome: boolean | undefined): string {
  const flags = [OUTLINES.get((outline ?? "NONE").toUpperCase()) ?? outline ?? "", monochrome === true ? "MONOCHROME" : ""];
  return flags.filter((flag) => flag !== "").join(", ");
}

function scriptSource(source: string, at: SourceLocation, parameters: string | null): string {
  const padding = "\n".repeat(at.line - 1);
  return parameters === null ? padding + source : `${padding}return function(${["self", parameters].filter((part) => part !== "").join(", ")}) ${source}\nend`;
}

const GAME_TOOLTIP_TEMPLATE = "GameTooltipTemplate";

function emptyFrame(type: string, at: SourceLocation, name: string | null, virtual: boolean, inherits: string[]): FrameDefinition {
  return {
    kind: "frame",
    type,
    at,
    name,
    virtual,
    intrinsic: false,
    inherits,
    mixins: [],
    secureMixins: [],
    properties: {},
    extraAttributes: new Map(),
    size: null,
    anchors: [],
    keyValues: [],
    scripts: [],
    animations: [],
    extraChildren: [],
    layers: [],
    frames: [],
    frameAttributes: [],
    widgetChildren: new Map(),
  };
}

/**
 * Runs XML load plans and creates frames from definitions. One instance
 * holds the templates of a preview session, and defines the font objects its
 * XML declares. It starts with an empty `GameTooltipTemplate`, since tooltips
 * add their lines as they are filled. Problems that do not
 * stop the file (unknown templates, missing mixins or functions, values the
 * frame model rejects) are recorded as load errors naming the element, file
 * and line, and the rest of the frame is still built. Constructs the model
 * does not implement go to the not-modelled log instead.
 */
export class XmlLoader {
  readonly templates = new TemplateRegistry();
  private readonly lua: LuaRuntime;
  private readonly widgets: WidgetBinding;
  private readonly errors: ErrorLog;
  private readonly notModelled: NotModelledLog;
  private readonly system: FrameSystem;
  private readonly reported = new Set<string>();
  private readonly mixin: LuaFunctionRef;
  private readonly append: LuaFunctionRef;
  private readonly chain: LuaFunctionRef;
  private readonly method: LuaFunctionRef;

  constructor(lua: LuaRuntime, widgets: WidgetBinding, errors: ErrorLog, notModelled: NotModelledLog) {
    this.lua = lua;
    this.widgets = widgets;
    this.errors = errors;
    this.notModelled = notModelled;
    this.system = widgets.system;
    const [mixin, append, chain, method] = lua.run(XML_HELPERS_LUA, "=xml").values;
    if (!isFunction(mixin) || !isFunction(append) || !isFunction(chain) || !isFunction(method)) throw new Error("XML helpers did not return their functions");
    this.mixin = mixin;
    this.append = append;
    this.chain = chain;
    this.method = method;
    this.templates.register({ ...emptyFrame("GameTooltip", { file: "<builtin>", line: 0 }, GAME_TOOLTIP_TEMPLATE, true, []), name: GAME_TOOLTIP_TEMPLATE });
  }

  /**
   * Performs the steps of `plan` in order. Lua files get `args` as their
   * varargs; inline scripts and script bodies are compiled with the XML file
   * as chunk name and their own line numbers.
   */
  run(plan: LoadPlan, args: LuaValue[]): void {
    for (const problem of plan.problems) this.errors.record({ message: problem.message, file: problem.file, line: problem.line, call: null, stack: null });
    for (const { element, attribute, file, line } of plan.unrecognised) {
      this.skip({ file, line }, attribute === null ? `XML element <${element}>` : `XML attribute ${attribute} on <${element}>`);
    }
    for (const step of plan.steps) {
      switch (step.kind) {
        case "lua":
          this.errors.run("load", step.source, step.path, args);
          break;
        case "inlineScript":
          this.errors.run("load", scriptSource(step.source, step.at, null), step.at.file);
          break;
        case "template":
          this.templates.register(step.definition);
          break;
        case "font":
          this.defineFont(step.definition);
          break;
        case "frame":
          this.instantiate(step.definition);
          break;
      }
    }
  }

  /**
   * `CreateFrame(frameType [, name, parent, templates])`. An unknown template
   * is recorded with the client's message at the calling line, and the frame
   * is created with the templates that do exist. A `frameType` naming an
   * intrinsic builds its base widget type with the intrinsic applied first.
   * When every template and the intrinsic are defined in client files,
   * whatever goes wrong while they are applied and while `OnLoad` and
   * `OnShow` run is filed as the client's, still at the calling line.
   */
  createFrame(frameType: LuaValue | undefined, name: LuaValue | undefined, parent: LuaValue | undefined, templates: LuaValue | undefined): LuaTableRef {
    const requested = typeof templates === "string" ? templates.split(",").map((template) => template.trim()).filter((template) => template !== "") : [];
    const inherits = requested.filter((template) => this.templates.get(template) !== null);
    for (const template of requested.filter((name) => !inherits.includes(name))) {
      this.errors.recordAt(`CreateFrame(): Couldn't find inherited node "${template}"`, "CreateFrame", this.widgets.callerStack());
    }
    const intrinsic = typeof frameType === "string" ? this.templates.intrinsicBase(frameType) : null;
    const frame = this.widgets.createFrame(intrinsic ?? frameType, name, parent);
    if (inherits.length > 0 || intrinsic !== null) {
      const at = this.errors.locate(this.widgets.callerStack()) ?? { file: "CreateFrame", line: 0 };
      const type = typeof frameType === "string" && intrinsic !== null ? frameType : frame.GetObjectType();
      const build = () => {
        const resolved = this.resolve(emptyFrame(type, at, null, false, inherits));
        const created: Frame[] = [];
        const anchors: Array<() => void> = [];
        this.applyFrame(frame, resolved, created, anchors);
        for (const apply of anchors) apply();
        this.loaded(created);
      };
      const used = intrinsic === null ? inherits : [type, ...inherits];
      if (requested.length === inherits.length && used.every((template) => isClientFile(this.templates.get(template)?.at.file ?? ""))) this.errors.duringClient(build);
      else build();
    }
    return this.widgets.tableOf(frame);
  }

  private instantiate(definition: FrameDefinition): void {
    const resolved = this.resolve(definition);
    const created: Frame[] = [];
    const anchors: Array<() => void> = [];
    this.build(resolved, null, created, anchors);
    for (const apply of anchors) apply();
    this.loaded(created);
  }

  private resolve(definition: FrameDefinition): FrameDefinition {
    const { definition: resolved, problems } = this.templates.resolveFrame(definition);
    for (const problem of problems) this.errors.record({ message: problem.message, file: problem.file, line: problem.line, call: null, stack: null });
    return resolved;
  }

  private loaded(created: readonly Frame[]): void {
    for (const frame of created) this.widgets.runScript(frame, "OnLoad", [], this.errors.phase);
    for (const frame of created) if (frame.IsVisible()) this.widgets.runScript(frame, "OnShow", [], this.errors.phase);
  }

  private build(definition: FrameDefinition, parent: Frame | null, created: Frame[], anchors: Array<() => void>): Frame | null {
    let owner = parent;
    const parentName = definition.properties.parent;
    if (parentName !== undefined) {
      owner = this.system.resolveFrame(this.substitute(parentName, parent));
      if (owner === null) this.report(definition.at, `${label(definition)} parent "${parentName}" does not exist`);
    }
    let frame: Frame;
    try {
      frame = this.system.CreateFrame(definition.type, definition.name === null ? null : this.substitute(definition.name, owner), owner);
    } catch (error) {
      if (error instanceof UnknownFrameTypeError) {
        this.skip(definition.at, `frame type ${definition.type}`);
        return null;
      }
      if (!(error instanceof WidgetError)) throw error;
      this.report(definition.at, `${label(definition)} could not be created: ${error.message}`);
      return null;
    }
    this.applyFrame(frame, definition, created, anchors);
    return frame;
  }

  private applyFrame(frame: Frame, definition: FrameDefinition, created: Frame[], anchors: Array<() => void>): void {
    this.applyObject(frame, definition);
    const { properties } = definition;
    if (properties.minValue !== undefined || properties.maxValue !== undefined) {
      if (frame instanceof Slider || frame instanceof StatusBar) {
        const [min, max] = frame.GetMinMaxValues();
        this.call(frame, definition, "minValue", "SetMinMaxValues", [properties.minValue ?? min, properties.maxValue ?? max]);
      } else {
        this.skip(definition.at, "attribute minValue");
      }
    }
    if (properties.defaultValue !== undefined) this.call(frame, definition, "defaultValue", "SetValue", [properties.defaultValue]);
    for (const attribute of ["registerForClicks", "registerForDrag"] as const) {
      const value = properties[attribute];
      const method = attribute === "registerForClicks" ? "RegisterForClicks" : "RegisterForDrag";
      if (value !== undefined) this.call(frame, definition, attribute, method, value.split(",").map((part) => part.trim()));
    }
    anchors.push(() => {
      this.applyAnchors(frame, definition);
      this.applyAnimations(frame, definition);
    });
    for (const [slot, child] of definition.widgetChildren) {
      switch (child.kind) {
        case "texture":
          this.applySlotTexture(frame, definition, slot, child.definition);
          break;
        case "fontString": {
          const fontString = this.createRegion(frame, child.definition, "OVERLAY", 0);
          if (fontString === null) break;
          this.applyRegion(fontString, child.definition);
          this.applyAnchors(fontString, child.definition);
          this.applyAnimations(fontString, child.definition);
          this.slot(frame, definition, slot, [fontString]);
          break;
        }
        case "frame": {
          const scrollChild = this.build(child.definition, frame, created, anchors);
          if (scrollChild !== null) this.slot(frame, definition, slot, [scrollChild]);
          break;
        }
        case "font": {
          const font = this.fontObject(child.style, child.at);
          if (font !== null) this.slot(frame, definition, slot, [font]);
          break;
        }
        case "color": {
          const color = this.color(child.color, definition.at, label(definition));
          if (color !== null) this.slot(frame, definition, slot, color);
          break;
        }
        case "insets":
          this.slot(frame, definition, slot, [child.insets.left, child.insets.right, child.insets.top, child.insets.bottom]);
          break;
        case "offset":
          this.slot(frame, definition, slot, [child.offset.x ?? 0, child.offset.y ?? 0]);
          break;
      }
    }
    if (properties.text !== undefined) this.applyText(frame, definition, properties.text);
    for (const layer of definition.layers) {
      for (const regionDefinition of layer.regions) {
        const region = this.createRegion(frame, regionDefinition, layer.level, layer.subLevel);
        if (region === null) continue;
        this.applyRegion(region, regionDefinition);
        anchors.push(() => {
          this.applyAnchors(region, regionDefinition);
          this.applyAnimations(region, regionDefinition);
          if (regionDefinition.kind === "texture") this.applyMasks(region, regionDefinition);
        });
      }
    }
    for (const child of definition.frames) this.build(child, frame, created, anchors);
    for (const attribute of definition.frameAttributes) {
      const value = this.typedValue(attribute.type, attribute.value, attribute.at, `${label(definition)} Attribute "${attribute.name}"`);
      if (value !== undefined) this.call(frame, definition, "Attribute", "SetAttribute", [attribute.name, value], "<Attribute>");
    }
    this.applyScripts(frame, definition.scripts, label(definition));
    created.push(frame);
  }

  private applyObject(region: Region, definition: FrameDefinition | RegionDefinition): void {
    const table = this.widgets.tableOf(region);
    const parent = region.GetParent();
    const { parentKey, parentArray, hidden } = definition.properties;
    if (parent !== null && parentKey !== undefined) this.lua.setField(this.widgets.tableOf(parent), parentKey, table);
    if (parent !== null && parentArray !== undefined) this.lua.call(this.append, [this.widgets.tableOf(parent), parentArray, table]);
    for (const mixin of definition.mixins) {
      if (this.lua.call(this.mixin, [table, mixin]).values[0] !== true) this.report(definition.at, `${label(definition)} mixin "${mixin}" is not a table`);
    }
    if (definition.secureMixins.length > 0) this.skip(definition.at, "secureMixin");
    for (const keyValue of definition.keyValues) this.applyKeyValue(table, keyValue, label(definition));
    for (const [attribute, value] of Object.entries(definition.properties)) {
      if (SEPARATELY_APPLIED.has(attribute)) continue;
      const method = PROPERTY_METHODS.get(attribute);
      if (method === undefined) this.skip(definition.at, `attribute ${attribute}`);
      else this.call(region, definition, attribute, method, [value]);
    }
    if (hidden !== undefined) this.call(region, definition, "hidden", "SetShown", [!hidden]);
    const { size } = definition;
    if (size?.x !== null && size?.x !== undefined) this.call(region, definition, "Size", "SetWidth", [size.x]);
    if (size?.y !== null && size?.y !== undefined) this.call(region, definition, "Size", "SetHeight", [size.y]);
  }

  private applyKeyValue(table: LuaTableRef, keyValue: KeyValueDefinition, owner: string): void {
    const key = keyValue.keyType === "number" ? Number(keyValue.key) : keyValue.key;
    if (typeof key === "number" && Number.isNaN(key)) {
      this.report(keyValue.at, `${owner} KeyValue key "${keyValue.key}" is not a number`);
      return;
    }
    const value = keyValue.type === "global" ? this.lua.getGlobal(keyValue.value) : this.typedValue(keyValue.type, keyValue.value, keyValue.at, `${owner} KeyValue "${keyValue.key}"`);
    if (value !== undefined) this.lua.setField(table, key, value);
  }

  /** `raw` read as a string, number or boolean by `type` (a string when null); undefined, after reporting why, when it cannot be. */
  private typedValue(type: string | null, raw: string, at: SourceLocation, owner: string): LuaValue | undefined {
    switch (type ?? "string") {
      case "string":
        return raw;
      case "number": {
        const value = Number(raw);
        if (!Number.isNaN(value)) return value;
        this.report(at, `${owner} value "${raw}" is not a number`);
        return undefined;
      }
      case "boolean":
        return raw.toLowerCase() === "true";
      default:
        this.report(at, `${owner} has unsupported type "${type ?? ""}"`);
        return undefined;
    }
  }

  private applyAnimations(region: Region, definition: FrameDefinition | RegionDefinition): void {
    for (const group of definition.animations) this.animationGroup(region, group);
  }

  private animationGroup(region: Region, definition: AnimationGroupDefinition): void {
    const owner = definition.name === null ? "<AnimationGroup>" : `<AnimationGroup name="${definition.name}">`;
    const group = region.CreateAnimationGroup(definition.name === null ? null : this.substitute(definition.name, region));
    const table = this.widgets.tableOf(group);
    const regionTable = this.widgets.tableOf(region);
    const { parentKey, parentArray, looping, setToFinalAlpha } = definition.properties;
    if (parentKey !== undefined) this.lua.setField(regionTable, parentKey, table);
    if (parentArray !== undefined) this.lua.call(this.append, [regionTable, parentArray, table]);
    for (const mixin of definition.mixins) {
      if (this.lua.call(this.mixin, [table, mixin]).values[0] !== true) this.report(definition.at, `${owner} mixin "${mixin}" is not a table`);
    }
    for (const keyValue of definition.keyValues) this.applyKeyValue(table, keyValue, owner);
    if (looping !== undefined) this.attempt(definition.at, `${owner} attribute looping`, () => group.SetLooping(looping));
    if (setToFinalAlpha !== undefined) group.SetToFinalAlpha(setToFinalAlpha);
    for (const animation of definition.animations) this.animation(region, group, table, animation);
    this.applyScripts(group, definition.scripts, owner);
    this.skip(definition.at, "animation playback");
    this.widgets.runScript(group, "OnLoad", [], this.errors.phase);
  }

  private animation(region: Region, group: AnimationGroup, groupTable: LuaTableRef, definition: AnimationDefinition): void {
    const owner = `<${definition.type}>`;
    const animation = group.CreateAnimation(definition.type, definition.name === null ? null : this.substitute(definition.name, region));
    const table = this.widgets.tableOf(animation);
    const { properties } = definition;
    if (properties.parentKey !== undefined) this.lua.setField(groupTable, properties.parentKey, table);
    for (const keyValue of definition.keyValues) this.applyKeyValue(table, keyValue, owner);
    if (properties.smoothing !== undefined) this.invoke(animation, definition.at, owner, "attribute smoothing", "SetSmoothing", [properties.smoothing]);
    for (const [method, attributes, fallback] of ANIMATION_METHODS) {
      if (attributes.every((attribute) => properties[attribute] === undefined)) continue;
      const args = attributes.map((attribute) => properties[attribute] ?? fallback);
      this.invoke(animation, definition.at, owner, `attribute ${attributes.join("/")}`, method, args);
    }
    const { origin } = definition;
    if (origin !== null) this.invoke(animation, definition.at, owner, "<Origin>", "SetOrigin", [origin.point, origin.x, origin.y]);
    const target = this.animationTarget(region, properties);
    if (target !== null) {
      if (target.found === null) this.report(definition.at, `${owner} ${target.attribute} "${target.value}" does not exist`);
      else animation.SetTarget(target.found);
    }
    this.applyScripts(animation, definition.scripts, owner);
    this.widgets.runScript(animation, "OnLoad", [], this.errors.phase);
  }

  private animationTarget(region: Region, { childKey, targetKey, target }: AnimationDefinition["properties"]): { attribute: string; value: string; found: Region | null } | null {
    if (childKey !== undefined) return { attribute: "childKey", value: childKey, found: this.keyPath(region, childKey) };
    if (targetKey !== undefined) return { attribute: "targetKey", value: targetKey, found: this.keyPath(region, targetKey) };
    if (target !== undefined) return { attribute: "target", value: target, found: this.system.findByName(this.substitute(target, region)) ?? null };
    return null;
  }

  private applyMasks(mask: LayeredRegion, definition: TextureDefinition): void {
    for (const childKey of definition.maskedTextures) {
      const target = this.keyPath(mask.GetParent(), childKey);
      if (target instanceof TextureBase) this.attempt(definition.at, `${label(definition)} <MaskedTexture>`, () => target.AddMaskTexture(mask));
      else this.report(definition.at, `${label(definition)} MaskedTexture childKey "${childKey}" is not a texture`);
    }
  }

  private createRegion(frame: Frame, definition: RegionDefinition, layer: string, subLevel: number): LayeredRegion | null {
    const name = definition.name === null ? null : this.substitute(definition.name, frame);
    try {
      switch (definition.type) {
        case "MaskTexture":
          return frame.CreateMaskTexture(name, layer, subLevel);
        case "Line":
          return frame.CreateLine(name, layer, subLevel);
        case "FontString": {
          const fontString = frame.CreateFontString(name, layer);
          fontString.SetDrawLayer(layer, subLevel);
          return fontString;
        }
        default:
          return frame.CreateTexture(name, layer, subLevel);
      }
    } catch (error) {
      if (!(error instanceof WidgetError)) throw error;
      this.report(definition.at, `${label(definition)} could not be created: ${error.message}`);
      return null;
    }
  }

  private applyRegion(region: LayeredRegion, definition: RegionDefinition): void {
    this.applyObject(region, definition);
    if (definition.scripts.length > 0) this.skip(definition.at, `<Scripts> on a ${definition.type}`);
    if (definition.kind === "texture") this.applyTexture(region, definition);
    else if (region instanceof FontString) this.applyFontString(region, definition);
  }

  private applyTexture(texture: LayeredRegion, definition: TextureDefinition): void {
    const { atlas, useAtlasSize, file, hWrapMode, vWrapMode } = definition.properties;
    if (file !== undefined) this.call(texture, definition, "file", "SetTexture", [file, hWrapMode, vWrapMode]);
    else if (hWrapMode !== undefined || vWrapMode !== undefined) this.skip(definition.at, "wrap modes without a file");
    if (atlas !== undefined) this.call(texture, definition, "atlas", "SetAtlas", [atlas, useAtlasSize ?? false]);
    if (definition.color !== null) {
      const color = this.color(definition.color, definition.at, label(definition));
      if (color !== null) this.call(texture, definition, "Color", "SetColorTexture", color);
    }
    const coords = definition.texCoords;
    if (coords?.kind === "rect") this.call(texture, definition, "TexCoords", "SetTexCoord", [coords.left, coords.right, coords.top, coords.bottom]);
    if (coords?.kind === "corners") this.call(texture, definition, "TexCoords", "SetTexCoord", [...coords.values]);
    if (definition.gradient !== null) this.skip(definition.at, "<Gradient>");
  }

  private applyFontString(fontString: FontString, definition: FontStringDefinition): void {
    if (definition.fontObject !== null) {
      const font = this.fontObject(definition.fontObject, definition.at);
      if (font !== null) fontString.SetFontObject(font);
    }
    const { outline, monochrome } = definition.properties;
    const named = definition.properties.font === undefined ? undefined : this.system.findFont(definition.properties.font);
    if (named !== undefined) fontString.SetFontObject(named);
    const font = named === undefined ? definition.properties.font : undefined;
    if (font !== undefined || definition.fontHeight !== null || outline !== undefined || monochrome !== undefined) {
      const current = fontString.GetFont();
      const path = font ?? current?.[0];
      const height = definition.fontHeight ?? current?.[1];
      if (path === undefined || height === undefined) this.report(definition.at, `${label(definition)} needs a font file and a height`);
      else this.call(fontString, definition, "font", "SetFont", [path, height, fontFlags(outline, monochrome)]);
    }
    if (definition.color !== null) {
      const color = this.color(definition.color, definition.at, label(definition));
      if (color !== null) this.call(fontString, definition, "Color", "SetTextColor", color);
    }
    if (definition.shadow !== null) this.applyShadow(fontString, definition.at, label(definition), definition.shadow);
    if (definition.properties.text !== undefined) this.applyText(fontString, definition, definition.properties.text);
  }

  private applyShadow(target: FontString | Font, at: SourceLocation, owner: string, shadow: ShadowDefinition): void {
    if (shadow.color !== null) {
      const color = this.color(shadow.color, at, owner);
      if (color !== null) this.attempt(at, `${owner} Shadow`, () => target.SetShadowColor(...color));
    }
    if (shadow.offset !== null) this.attempt(at, `${owner} Shadow`, () => target.SetShadowOffset(shadow.offset?.x ?? 0, shadow.offset?.y ?? 0));
  }

  private defineFont(definition: (FontDefinition | FontFamilyDefinition) & { readonly name: string }): void {
    const source = definition.kind === "font" ? definition : definition.members[0]?.font;
    const parent = source === undefined || source.inherits === null ? null : this.fontObject(source.inherits, source.at);
    const font = new Font(this.system, definition.name);
    this.widgets.tableOf(font);
    if (source === undefined) return;
    const owner = `<Font name="${definition.name}">`;
    if (parent !== null) font.SetFontObject(parent);
    const { properties } = source;
    const current = font.GetFont();
    const path = properties.font ?? current?.[0];
    const height = source.fontHeight ?? properties.height ?? current?.[1];
    if (path !== undefined && height !== undefined) this.attempt(source.at, owner, () => font.SetFont(path, height, fontFlags(properties.outline, properties.monochrome)));
    if (source.color !== null) {
      const color = this.color(source.color, source.at, owner);
      if (color !== null) this.attempt(source.at, owner, () => font.SetTextColor(...color));
    }
    if (source.shadow !== null) this.applyShadow(font, source.at, owner, source.shadow);
    const { justifyH, justifyV, spacing } = properties;
    if (justifyH !== undefined) this.attempt(source.at, owner, () => font.SetJustifyH(justifyH));
    if (justifyV !== undefined) this.attempt(source.at, owner, () => font.SetJustifyV(justifyV));
    if (spacing !== undefined) this.attempt(source.at, owner, () => font.SetSpacing(spacing));
  }

  private fontObject(name: string, at: SourceLocation): Font | null {
    const font = this.system.findFont(name);
    if (font !== undefined) return font;
    const key = `font:${name}`;
    if (!this.reported.has(key)) {
      this.reported.add(key);
      this.errors.record({ message: `${at.file}:${at.line}: Font object "${name}" is not available`, file: at.file, line: at.line, call: null, stack: null });
    }
    return null;
  }

  private applyText(region: Region, definition: FrameDefinition | FontStringDefinition, text: string): void {
    const global = this.lua.getGlobal(text);
    this.call(region, definition, "text", "SetText", [typeof global === "string" ? global : text]);
  }

  private applySlotTexture(frame: Frame, definition: FrameDefinition, slot: string, texture: TextureDefinition): void {
    let placed: Texture | null = null;
    if (slot === "ThumbTexture" && frame instanceof Slider) {
      frame.SetThumbTexture(texture.properties.file ?? null);
      placed = frame.GetThumbTexture();
    } else if (slot === "BarTexture" && frame instanceof StatusBar) {
      frame.SetStatusBarTexture(texture.properties.file ?? null);
      placed = frame.GetStatusBarTexture();
    }
    if (placed !== null) {
      this.applyRegion(placed, texture);
      return;
    }
    const target = TEXTURE_SLOTS.get(slot);
    if (target === undefined || typeof Reflect.get(frame, target[0]) !== "function") {
      this.skip(texture.at, `<${slot}>`);
      return;
    }
    const [method, layer] = target;
    const created = this.createRegion(frame, texture, texture.properties.drawLayer ?? layer, 0);
    if (created === null) return;
    this.applyRegion(created, texture);
    this.applyAnchors(created, texture);
    this.applyAnimations(created, texture);
    this.call(frame, definition, slot, method, [created], `<${slot}>`);
  }

  private slot(frame: Frame, definition: FrameDefinition, slot: string, args: unknown[]): void {
    const method = SLOT_METHODS.get(slot);
    if (method === undefined) this.skip(definition.at, `<${slot}>`);
    else this.call(frame, definition, slot, method, args, `<${slot}>`);
  }

  private applyAnchors(region: Region, definition: FrameDefinition | RegionDefinition): void {
    if (definition.properties.setAllPoints === true) this.call(region, definition, "setAllPoints", "SetAllPoints", []);
    for (const anchor of definition.anchors) {
      const relative = this.relativeOf(region, anchor);
      if (relative === undefined) {
        this.report(anchor.at, `${label(definition)} anchor ${anchor.point} relative to "${anchor.relativeKey ?? anchor.relativeTo ?? ""}" does not exist`);
        continue;
      }
      this.call(region, definition, "Anchor", "SetPoint", [anchor.point, relative, anchor.relativePoint ?? anchor.point, anchor.x, anchor.y], "<Anchor>");
    }
  }

  /** The region reached from `region` through the dot-separated keys of `path`, where `$parent` steps to the parent. */
  private keyPath(region: Region, path: string): Region | null {
    let current: Region | null = region;
    for (const segment of path.split(".")) {
      if (current === null) return null;
      current = /^\$parent$/i.test(segment) ? current.GetParent() : this.widgets.regionOf(this.lua.getField(this.widgets.tableOf(current), segment));
    }
    return current;
  }

  private relativeOf(region: Region, anchor: AnchorDefinition): Region | string | null | undefined {
    if (anchor.relativeKey !== null) return this.keyPath(region, anchor.relativeKey) ?? undefined;
    if (anchor.relativeTo === null) return null;
    if (/^\$parent$/i.test(anchor.relativeTo)) return region.GetParent();
    return this.substitute(anchor.relativeTo, region.GetParent());
  }

  private applyScripts(object: ScriptObject, scripts: readonly ScriptDefinition[], owner: string): void {
    for (const script of scripts) {
      const handlers = script.actions.flatMap((action) => this.handler(script.handler, action, owner));
      const [first, ...rest] = handlers;
      if (first === undefined) continue;
      const combined = rest.length === 0 ? first : this.lua.call(this.chain, handlers).values[0];
      if (!isFunction(combined)) continue;
      const order = script.intrinsicOrder === "none" ? null : script.intrinsicOrder;
      if (!this.widgets.setHandler(object, script.handler, combined, order)) this.report(script.at, `${owner} script ${script.handler} is not supported`);
    }
  }

  private handler(script: string, action: ScriptAction, owner: string): LuaFunctionRef[] {
    switch (action.kind) {
      case "body": {
        const compiled = this.errors.run(this.errors.phase, scriptSource(action.source, action.at, HANDLER_PARAMETERS.get(script) ?? "..."), action.at.file).values[0];
        return isFunction(compiled) ? [compiled] : [];
      }
      case "method": {
        const caller = this.lua.call(this.method, [action.name, `${action.at.file}:${action.at.line}`]).values[0];
        return isFunction(caller) ? [caller] : [];
      }
      case "function": {
        const global = this.lua.getGlobal(action.name);
        if (isFunction(global)) return [global];
        this.report(action.at, `${owner} ${script} function "${action.name}" is not defined`);
        return [];
      }
    }
  }

  private color(color: ColorDefinition, at: SourceLocation, owner: string): [number, number, number, number] | null {
    if (color.kind === "rgba") return [color.r, color.g, color.b, color.a];
    const table = this.lua.getGlobal(color.name);
    if (!isTable(table)) {
      this.report(at, `${owner} color "${color.name}" does not exist`);
      return null;
    }
    const channel = (key: string, fallback: number): number => {
      const value = this.lua.getField(table, key);
      return typeof value === "number" ? value : fallback;
    };
    return [channel("r", 0), channel("g", 0), channel("b", 0), channel("a", 1)];
  }

  private call(region: Region, definition: ObjectDefinition, attribute: string, method: string, args: unknown[], what = `attribute ${attribute}`): void {
    this.invoke(region, definition.at, label(definition), what, method, args);
  }

  /** Calls `target[method](...args)`, recording `what` as not modelled when the model has no such method. */
  private invoke(target: object, at: SourceLocation, owner: string, what: string, method: string, args: unknown[]): void {
    const fn: unknown = Reflect.get(target, method);
    if (typeof fn !== "function") {
      this.skip(at, what);
      return;
    }
    this.attempt(at, `${owner} ${what}`, () => Reflect.apply(fn, target, args));
  }

  private attempt(at: SourceLocation, what: string, action: () => unknown): void {
    try {
      action();
    } catch (error) {
      if (!(error instanceof WidgetError)) throw error;
      this.report(at, `${what}: ${error.message}`);
    }
  }

  private substitute(name: string, parent: Region | null): string {
    let named = parent;
    while (named !== null && named.GetName() === null) named = named.GetParent();
    return name.replace(/\$parent/gi, named?.GetName() ?? "");
  }

  private skip(at: SourceLocation, what: string): void {
    this.notModelled.record(what, at.file, at.line);
  }

  private report(at: SourceLocation, message: string): void {
    const full = `${at.file}:${at.line}: ${message}`;
    if (this.reported.has(full)) return;
    this.reported.add(full);
    this.errors.record({ message: full, file: at.file, line: at.line, call: null, stack: null });
  }
}
