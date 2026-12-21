import type {
  AnchorDefinition,
  AnimationDefinition,
  AnimationGroupDefinition,
  AnimationGroupValues,
  AnimationOrigin,
  AnimationValues,
  ColorDefinition,
  Dimension,
  FontDefinition,
  FontFamilyDefinition,
  FontStringDefinition,
  FontStringValues,
  FontValues,
  FrameAttributeDefinition,
  FrameDefinition,
  FrameValues,
  GradientDefinition,
  Insets,
  KeyValueDefinition,
  LayerDefinition,
  ObjectDefinition,
  RegionDefinition,
  RegionValues,
  ScriptAction,
  ScriptDefinition,
  ShadowDefinition,
  SourceLocation,
  TexCoordsDefinition,
  TextureDefinition,
  TextureValues,
  UiDocument,
  UiEntry,
  UnrecognisedXml,
  WidgetChild,
  XmlProblem,
} from "./definitions.ts";
import type { XmlDocument, XmlElement } from "./parser.ts";

/** What {@link readUi} found in one document. */
export interface UiReadResult {
  readonly ui: UiDocument;
  readonly problems: readonly XmlProblem[];
  readonly unrecognised: readonly UnrecognisedXml[];
}

type PropertyReaders<V> = { readonly [K in keyof V]: (value: string) => V[K] | null };

const text = (value: string): string => value;

const flag = (value: string): boolean | null => {
  const lower = value.trim().toLowerCase();
  return lower === "true" || lower === "1" ? true : lower === "false" || lower === "0" ? false : null;
};

const number = (value: string): number | null => {
  const parsed = Number(value);
  return value.trim() === "" || !Number.isFinite(parsed) ? null : parsed;
};

const REGION_READERS: PropertyReaders<RegionValues> = {
  parentKey: text,
  parentArray: text,
  hidden: flag,
  setAllPoints: flag,
  alpha: number,
  scale: number,
  ignoreParentAlpha: flag,
  ignoreParentScale: flag,
};

const FRAME_READERS: PropertyReaders<FrameValues> = {
  ...REGION_READERS,
  parent: text,
  id: number,
  text,
  frameStrata: text,
  frameLevel: number,
  drawLayer: text,
  useParentLevel: flag,
  fixedFrameStrata: flag,
  fixedFrameLevel: flag,
  toplevel: flag,
  enableMouse: flag,
  enableMouseClicks: flag,
  enableMouseMotion: flag,
  enableKeyboard: flag,
  propagateMouseInput: text,
  movable: flag,
  resizable: flag,
  clampedToScreen: flag,
  clipChildren: flag,
  flattenRenderLayers: flag,
  dontSavePosition: flag,
  registerForClicks: text,
  registerForDrag: text,
  motionScriptsWhileDisabled: flag,
  hyperlinksEnabled: flag,
  autoFocus: flag,
  multiLine: flag,
  numeric: flag,
  password: flag,
  letters: number,
  historyLines: number,
  orientation: text,
  minValue: number,
  maxValue: number,
  defaultValue: number,
  valueStep: number,
  obeyStepOnDrag: flag,
  reverseFill: flag,
  reverse: flag,
  drawSwipe: flag,
  drawEdge: flag,
  drawBling: flag,
  hideCountdownNumbers: flag,
};

const TEXTURE_READERS: PropertyReaders<TextureValues> = {
  ...REGION_READERS,
  file: text,
  atlas: text,
  useAtlasSize: flag,
  alphaMode: text,
  drawLayer: text,
  horizTile: flag,
  vertTile: flag,
  hWrapMode: text,
  vWrapMode: text,
  desaturated: flag,
  snapToPixelGrid: flag,
  texelSnappingBias: number,
  rotation: number,
  thickness: number,
};

const FONT_STRING_READERS: PropertyReaders<FontStringValues> = {
  ...REGION_READERS,
  font: text,
  text,
  justifyH: text,
  justifyV: text,
  outline: text,
  monochrome: flag,
  maxLines: number,
  wordwrap: flag,
  nonspacewrap: flag,
  indented: flag,
  spacing: number,
};

const FONT_READERS: PropertyReaders<FontValues> = {
  font: text,
  height: number,
  outline: text,
  monochrome: flag,
  justifyH: text,
  justifyV: text,
  spacing: number,
  fixedSize: flag,
  filter: flag,
};

const ANIMATION_GROUP_READERS: PropertyReaders<AnimationGroupValues> = {
  parentKey: text,
  parentArray: text,
  looping: text,
  setToFinalAlpha: flag,
};

const ANIMATION_READERS: PropertyReaders<AnimationValues> = {
  parentKey: text,
  childKey: text,
  target: text,
  targetKey: text,
  duration: number,
  order: number,
  startDelay: number,
  endDelay: number,
  smoothing: text,
  fromAlpha: number,
  toAlpha: number,
  offsetX: number,
  offsetY: number,
  offsetU: number,
  offsetV: number,
  scaleX: number,
  scaleY: number,
  fromScaleX: number,
  fromScaleY: number,
  toScaleX: number,
  toScaleY: number,
  degrees: number,
  radians: number,
  flipBookRows: number,
  flipBookColumns: number,
  flipBookFrames: number,
  flipBookFrameWidth: number,
  flipBookFrameHeight: number,
};

const ANIMATION_TYPES = new Set([
  "Animation",
  "Alpha",
  "Translation",
  "LineTranslation",
  "Scale",
  "LineScale",
  "Rotation",
  "TextureCoordTranslation",
  "FlipBook",
  "VertexColor",
  "Path",
]);

const OBJECT_ATTRIBUTES = ["name", "virtual", "inherits", "mixin", "secureMixin"];
const FRAME_ATTRIBUTES = [...OBJECT_ATTRIBUTES, "intrinsic"];
const TEXTURE_TYPES = new Set(["Texture", "MaskTexture", "Line"]);

const WIDGET_CHILD_KINDS: ReadonlyMap<string, WidgetChild["kind"]> = new Map([
  ...[
    "NormalTexture",
    "PushedTexture",
    "DisabledTexture",
    "HighlightTexture",
    "CheckedTexture",
    "DisabledCheckedTexture",
    "ThumbTexture",
    "BarTexture",
    "SwipeTexture",
    "EdgeTexture",
    "BlingTexture",
    "ColorWheelTexture",
    "ColorWheelThumbTexture",
    "ColorValueTexture",
    "ColorValueThumbTexture",
    "ColorAlphaTexture",
    "ColorAlphaThumbTexture",
  ].map((name): [string, WidgetChild["kind"]] => [name, "texture"]),
  ...["ButtonText", "FontString", "FontStringHeader1", "FontStringHeader2", "FontStringHeader3"].map((name): [string, WidgetChild["kind"]] => [name, "fontString"]),
  ...["NormalFont", "HighlightFont", "DisabledFont"].map((name): [string, WidgetChild["kind"]] => [name, "font"]),
  ...["BarColor", "NormalColor", "HighlightColor", "DisabledColor"].map((name): [string, WidgetChild["kind"]] => [name, "color"]),
  ...["HitRectInsets", "TextInsets", "ViewInsets"].map((name): [string, WidgetChild["kind"]] => [name, "insets"]),
  ["PushedTextOffset", "offset"],
  ["ScrollChild", "frame"],
]);

function list(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item !== "");
}

function elementChildren(element: XmlElement): XmlElement[] {
  return element.children.filter((child) => child.kind === "element");
}

class Reader {
  readonly problems: XmlProblem[] = [];
  readonly unrecognised: UnrecognisedXml[] = [];
  private readonly file: string;

  constructor(file: string) {
    this.file = file;
  }

  entries(parent: XmlElement): UiEntry[] {
    return elementChildren(parent).flatMap((element): UiEntry[] => {
      switch (element.name) {
        case "Script":
          return this.script(element);
        case "Include":
          return this.include(element);
        case "Font":
          return [this.font(element)];
        case "FontFamily":
          return [this.fontFamily(element)];
        case "FontString":
          return [this.fontString(element, "FontString")];
        case "AnimationGroup":
          return [this.animationGroup(element)];
        case "ScopedModifier":
          this.checkAttributes(element, []);
          return this.entries(element);
        default:
          return [TEXTURE_TYPES.has(element.name) ? this.texture(element, element.name) : this.frame(element)];
      }
    });
  }

  private script(element: XmlElement): UiEntry[] {
    this.checkAttributes(element, ["file"]);
    const file = element.attributes.get("file");
    if (file !== undefined) return [{ kind: "scriptFile", file, at: this.at(element) }];
    const body = this.body(element);
    return body === null ? [] : [{ kind: "inlineScript", source: body.source, at: body.at }];
  }

  private include(element: XmlElement): UiEntry[] {
    this.checkAttributes(element, ["file"]);
    const file = element.attributes.get("file");
    if (file !== undefined) return [{ kind: "include", file, at: this.at(element) }];
    this.problem(element, "<Include> without a file attribute");
    return [];
  }

  private frame(element: XmlElement): FrameDefinition {
    const layers: LayerDefinition[] = [];
    const frames: FrameDefinition[] = [];
    const frameAttributes: FrameAttributeDefinition[] = [];
    const widgetChildren = new Map<string, WidgetChild>();
    const extraMixins: string[] = [];
    const common = this.object(element, FRAME_READERS, FRAME_ATTRIBUTES, (child) => {
      const widgetKind = WIDGET_CHILD_KINDS.get(child.name);
      if (widgetKind !== undefined) {
        const widgetChild = this.widgetChild(child, widgetKind);
        if (widgetChild !== null) widgetChildren.set(child.name, widgetChild);
        return true;
      }
      switch (child.name) {
        case "Layers":
          layers.push(...this.layers(child));
          return true;
        case "Frames":
          this.checkAttributes(child, []);
          frames.push(...elementChildren(child).map((frame) => this.frame(frame)));
          return true;
        case "Attributes":
          frameAttributes.push(...this.frameAttributes(child));
          return true;
        case "Mixins":
          extraMixins.push(...this.mixins(child));
          return true;
        default:
          return false;
      }
    });
    return {
      kind: "frame",
      ...common,
      mixins: [...common.mixins, ...extraMixins],
      intrinsic: this.flag(element, "intrinsic"),
      layers,
      frames,
      frameAttributes,
      widgetChildren,
    };
  }

  private texture(element: XmlElement, type: string): TextureDefinition {
    let color: ColorDefinition | null = null;
    let texCoords: TexCoordsDefinition | null = null;
    let gradient: GradientDefinition | null = null;
    const maskedTextures: string[] = [];
    const common = this.object(element, TEXTURE_READERS, OBJECT_ATTRIBUTES, (child) => {
      switch (child.name) {
        case "Color":
          color = this.color(child);
          return true;
        case "TexCoords":
          texCoords = this.texCoords(child);
          return true;
        case "Gradient":
          gradient = this.gradient(child);
          return true;
        case "MaskedTextures":
          maskedTextures.push(...this.maskedTextures(child));
          return true;
        default:
          return false;
      }
    });
    return { kind: "texture", ...common, type, color, texCoords, gradient, maskedTextures };
  }

  private fontString(element: XmlElement, type: string): FontStringDefinition {
    let color: ColorDefinition | null = null;
    let shadow: ShadowDefinition | null = null;
    let fontHeight: number | null = null;
    const common = this.object(element, FONT_STRING_READERS, OBJECT_ATTRIBUTES, (child) => {
      switch (child.name) {
        case "Color":
          color = this.color(child);
          return true;
        case "Shadow":
          shadow = this.shadow(child);
          return true;
        case "FontHeight":
          fontHeight = this.fontHeight(child);
          return true;
        default:
          return false;
      }
    });
    return { kind: "fontString", ...common, type, color, shadow, fontHeight, fontObject: null };
  }

  private object<V>(
    element: XmlElement,
    readers: PropertyReaders<V>,
    structural: readonly string[],
    readChild: (child: XmlElement) => boolean,
  ): ObjectDefinition & { readonly properties: Partial<V> } {
    const properties = this.properties(element, readers);
    const extraAttributes = this.extraAttributes(element, readers, structural);
    let size: Dimension | null = null;
    const anchors: AnchorDefinition[] = [];
    const keyValues: KeyValueDefinition[] = [];
    const scripts: ScriptDefinition[] = [];
    const animations: AnimationGroupDefinition[] = [];
    const extraChildren: XmlElement[] = [];
    for (const child of elementChildren(element)) {
      switch (child.name) {
        case "Size":
          size = this.dimension(child);
          break;
        case "Anchors":
          anchors.push(...this.anchors(child));
          break;
        case "KeyValues":
          keyValues.push(...this.keyValues(child));
          break;
        case "Scripts":
          scripts.push(...this.scripts(child));
          break;
        case "Animations":
          this.checkAttributes(child, []);
          for (const group of elementChildren(child)) {
            if (group.name === "AnimationGroup") animations.push(this.animationGroup(group));
            else this.unrecognisedElement(group);
          }
          break;
        default:
          if (!readChild(child)) {
            extraChildren.push(child);
            this.unrecognisedElement(child);
          }
      }
    }
    return {
      type: element.name,
      at: this.at(element),
      name: element.attributes.get("name") ?? null,
      virtual: this.flag(element, "virtual"),
      inherits: list(element.attributes.get("inherits")),
      mixins: list(element.attributes.get("mixin")),
      secureMixins: list(element.attributes.get("secureMixin")),
      properties,
      extraAttributes,
      size,
      anchors,
      keyValues,
      scripts,
      animations,
      extraChildren,
    };
  }

  private widgetChild(element: XmlElement, kind: WidgetChild["kind"]): WidgetChild | null {
    switch (kind) {
      case "texture":
        return { kind, definition: this.texture(element, "Texture") };
      case "fontString":
        return { kind, definition: this.fontString(element, "FontString") };
      case "frame":
        return this.scrollChild(element);
      case "font": {
        this.checkAttributes(element, ["style"]);
        const style = element.attributes.get("style");
        if (style !== undefined) return { kind, style, at: this.at(element) };
        this.problem(element, `<${element.name}> without a style attribute`);
        return null;
      }
      case "color":
        return { kind, color: this.color(element) };
      case "insets":
        return { kind, insets: this.insets(element) };
      case "offset":
        return { kind, offset: this.dimension(element) };
    }
  }

  private scrollChild(element: XmlElement): WidgetChild | null {
    this.checkAttributes(element, []);
    const [first, ...rest] = elementChildren(element);
    for (const extra of rest) this.unrecognisedElement(extra);
    if (first !== undefined) return { kind: "frame", definition: this.frame(first) };
    this.problem(element, "<ScrollChild> without a frame");
    return null;
  }

  private layers(element: XmlElement): LayerDefinition[] {
    this.checkAttributes(element, []);
    return elementChildren(element).flatMap((layer): LayerDefinition[] => {
      if (layer.name !== "Layer") {
        this.unrecognisedElement(layer);
        return [];
      }
      this.checkAttributes(layer, ["level", "textureSubLevel"]);
      const regions = elementChildren(layer).flatMap((child): RegionDefinition[] => {
        if (TEXTURE_TYPES.has(child.name)) return [this.texture(child, child.name)];
        if (child.name === "FontString") return [this.fontString(child, child.name)];
        this.unrecognisedElement(child);
        return [];
      });
      return [{ level: layer.attributes.get("level") ?? "ARTWORK", subLevel: this.number(layer, "textureSubLevel") ?? 0, regions, at: this.at(layer) }];
    });
  }

  private anchors(element: XmlElement): AnchorDefinition[] {
    this.checkAttributes(element, []);
    return elementChildren(element).flatMap((anchor): AnchorDefinition[] => {
      if (anchor.name !== "Anchor") {
        this.unrecognisedElement(anchor);
        return [];
      }
      this.checkAttributes(anchor, ["point", "relativeTo", "relativeKey", "relativePoint", "x", "y"]);
      let x = this.number(anchor, "x") ?? 0;
      let y = this.number(anchor, "y") ?? 0;
      for (const child of elementChildren(anchor)) {
        if (child.name !== "Offset") {
          this.unrecognisedElement(child);
          continue;
        }
        const offset = this.dimension(child);
        x = offset.x ?? 0;
        y = offset.y ?? 0;
      }
      const point = anchor.attributes.get("point");
      if (point === undefined) {
        this.problem(anchor, "<Anchor> without a point attribute");
        return [];
      }
      return [
        {
          point,
          relativeTo: anchor.attributes.get("relativeTo") ?? null,
          relativeKey: anchor.attributes.get("relativeKey") ?? null,
          relativePoint: anchor.attributes.get("relativePoint") ?? null,
          x,
          y,
          at: this.at(anchor),
        },
      ];
    });
  }

  private dimension(element: XmlElement): Dimension {
    this.checkAttributes(element, ["x", "y"]);
    let x = this.number(element, "x");
    let y = this.number(element, "y");
    for (const child of elementChildren(element)) {
      if (child.name !== "AbsDimension") {
        this.unrecognisedElement(child);
        continue;
      }
      this.checkAttributes(child, ["x", "y"]);
      x = this.number(child, "x") ?? x;
      y = this.number(child, "y") ?? y;
    }
    return { x, y };
  }

  private insets(element: XmlElement): Insets {
    const sides = (source: XmlElement): Insets => {
      this.checkAttributes(source, ["left", "right", "top", "bottom"]);
      return {
        left: this.number(source, "left") ?? 0,
        right: this.number(source, "right") ?? 0,
        top: this.number(source, "top") ?? 0,
        bottom: this.number(source, "bottom") ?? 0,
      };
    };
    let insets = sides(element);
    for (const child of elementChildren(element)) {
      if (child.name === "AbsInset") insets = sides(child);
      else this.unrecognisedElement(child);
    }
    return insets;
  }

  private keyValues(element: XmlElement): KeyValueDefinition[] {
    this.checkAttributes(element, []);
    return elementChildren(element).flatMap((keyValue): KeyValueDefinition[] => {
      if (keyValue.name !== "KeyValue") {
        this.unrecognisedElement(keyValue);
        return [];
      }
      this.checkAttributes(keyValue, ["key", "value", "type", "keyType"]);
      const key = keyValue.attributes.get("key");
      const value = keyValue.attributes.get("value");
      if (key === undefined || value === undefined) {
        this.problem(keyValue, "<KeyValue> needs both key and value attributes");
        return [];
      }
      return [{ key, value, type: keyValue.attributes.get("type") ?? null, keyType: keyValue.attributes.get("keyType") ?? null, at: this.at(keyValue) }];
    });
  }

  private frameAttributes(element: XmlElement): FrameAttributeDefinition[] {
    this.checkAttributes(element, []);
    return elementChildren(element).flatMap((attribute): FrameAttributeDefinition[] => {
      if (attribute.name !== "Attribute") {
        this.unrecognisedElement(attribute);
        return [];
      }
      this.checkAttributes(attribute, ["name", "value", "type"]);
      const name = attribute.attributes.get("name");
      const value = attribute.attributes.get("value");
      if (name === undefined || value === undefined) {
        this.problem(attribute, "<Attribute> needs both name and value attributes");
        return [];
      }
      return [{ name, value, type: attribute.attributes.get("type") ?? null, at: this.at(attribute) }];
    });
  }

  private mixins(element: XmlElement): string[] {
    this.checkAttributes(element, []);
    return elementChildren(element).flatMap((mixin): string[] => {
      if (mixin.name !== "Mixin") {
        this.unrecognisedElement(mixin);
        return [];
      }
      this.checkAttributes(mixin, ["key"]);
      const key = mixin.attributes.get("key");
      if (key !== undefined) return [key];
      this.problem(mixin, "<Mixin> without a key attribute");
      return [];
    });
  }

  private scripts(element: XmlElement): ScriptDefinition[] {
    this.checkAttributes(element, []);
    return elementChildren(element).map((handler) => {
      this.checkAttributes(handler, ["function", "method", "inherit", "intrinsicOrder"]);
      for (const child of elementChildren(handler)) this.unrecognisedElement(child);
      const at = this.at(handler);
      const inheritValue = handler.attributes.get("inherit")?.toLowerCase();
      if (inheritValue !== undefined && inheritValue !== "prepend" && inheritValue !== "append" && inheritValue !== "none") {
        this.problem(handler, `Invalid value "${inheritValue}" for attribute inherit of <${handler.name}>`);
      }
      const inherit = inheritValue === "prepend" || inheritValue === "append" ? inheritValue : null;
      const orderValue = handler.attributes.get("intrinsicOrder")?.toLowerCase();
      if (orderValue !== undefined && orderValue !== "precall" && orderValue !== "postcall" && orderValue !== "none") {
        this.problem(handler, `Invalid value "${orderValue}" for attribute intrinsicOrder of <${handler.name}>`);
      }
      const intrinsicOrder = orderValue === "precall" || orderValue === "postcall" || orderValue === "none" ? orderValue : null;
      const functionName = handler.attributes.get("function");
      const method = handler.attributes.get("method");
      const body = this.body(handler);
      const actions: ScriptAction[] =
        functionName !== undefined
          ? [{ kind: "function", name: functionName, at }]
          : method !== undefined
            ? [{ kind: "method", name: method, at }]
            : body !== null
              ? [{ kind: "body", source: body.source, at: body.at }]
              : [];
      return { handler: handler.name, inherit, intrinsicOrder, actions, at };
    });
  }

  private body(element: XmlElement): { source: string; at: SourceLocation } | null {
    const texts = element.children.filter((child) => child.kind === "text");
    const [first] = texts;
    if (first === undefined) return null;
    return { source: texts.map((child) => child.text).join(""), at: { file: this.file, line: first.line } };
  }

  private color(element: XmlElement): ColorDefinition {
    this.checkAttributes(element, ["r", "g", "b", "a", "color"]);
    const name = element.attributes.get("color");
    if (name !== undefined) return { kind: "named", name };
    return {
      kind: "rgba",
      r: this.number(element, "r") ?? 0,
      g: this.number(element, "g") ?? 0,
      b: this.number(element, "b") ?? 0,
      a: this.number(element, "a") ?? 1,
    };
  }

  private texCoords(element: XmlElement): TexCoordsDefinition {
    const corners = ["ULx", "ULy", "LLx", "LLy", "URx", "URy", "LRx", "LRy"];
    this.checkAttributes(element, ["left", "right", "top", "bottom", ...corners]);
    let source = element;
    for (const child of elementChildren(element)) {
      if (child.name !== "Rect") {
        this.unrecognisedElement(child);
        continue;
      }
      this.checkAttributes(child, corners);
      source = child;
    }
    if (corners.some((corner) => source.attributes.has(corner))) {
      const [ulx = 0, uly = 0, llx = 0, lly = 0, urx = 0, ury = 0, lrx = 0, lry = 0] = corners.map((corner) => this.number(source, corner) ?? 0);
      return { kind: "corners", values: [ulx, uly, llx, lly, urx, ury, lrx, lry] };
    }
    return {
      kind: "rect",
      left: this.number(element, "left") ?? 0,
      right: this.number(element, "right") ?? 1,
      top: this.number(element, "top") ?? 0,
      bottom: this.number(element, "bottom") ?? 1,
    };
  }

  private gradient(element: XmlElement): GradientDefinition {
    this.checkAttributes(element, ["orientation"]);
    let min: ColorDefinition | null = null;
    let max: ColorDefinition | null = null;
    for (const child of elementChildren(element)) {
      if (child.name === "MinColor") min = this.color(child);
      else if (child.name === "MaxColor") max = this.color(child);
      else this.unrecognisedElement(child);
    }
    return { orientation: element.attributes.get("orientation") ?? "HORIZONTAL", min, max };
  }

  private maskedTextures(element: XmlElement): string[] {
    this.checkAttributes(element, []);
    return elementChildren(element).flatMap((masked): string[] => {
      if (masked.name !== "MaskedTexture") {
        this.unrecognisedElement(masked);
        return [];
      }
      this.checkAttributes(masked, ["childKey"]);
      const childKey = masked.attributes.get("childKey");
      if (childKey !== undefined) return [childKey];
      this.problem(masked, "<MaskedTexture> without a childKey attribute");
      return [];
    });
  }

  private shadow(element: XmlElement): ShadowDefinition {
    this.checkAttributes(element, ["x", "y"]);
    const x = this.number(element, "x");
    const y = this.number(element, "y");
    let color: ColorDefinition | null = null;
    let offset: Dimension | null = x === null && y === null ? null : { x, y };
    for (const child of elementChildren(element)) {
      if (child.name === "Color") color = this.color(child);
      else if (child.name === "Offset") offset = this.dimension(child);
      else this.unrecognisedElement(child);
    }
    return { color, offset };
  }

  private fontHeight(element: XmlElement): number | null {
    this.checkAttributes(element, ["val"]);
    let height = this.number(element, "val");
    for (const child of elementChildren(element)) {
      if (child.name !== "AbsValue") {
        this.unrecognisedElement(child);
        continue;
      }
      this.checkAttributes(child, ["val"]);
      height = this.number(child, "val") ?? height;
    }
    return height;
  }

  private font(element: XmlElement): FontDefinition {
    let color: ColorDefinition | null = null;
    let shadow: ShadowDefinition | null = null;
    let fontHeight: number | null = null;
    const extraChildren: XmlElement[] = [];
    for (const child of elementChildren(element)) {
      if (child.name === "Color") color = this.color(child);
      else if (child.name === "Shadow") shadow = this.shadow(child);
      else if (child.name === "FontHeight") fontHeight = this.fontHeight(child);
      else {
        extraChildren.push(child);
        this.unrecognisedElement(child);
      }
    }
    return {
      kind: "font",
      at: this.at(element),
      name: element.attributes.get("name") ?? null,
      virtual: this.flag(element, "virtual"),
      inherits: element.attributes.get("inherits") ?? null,
      properties: this.properties(element, FONT_READERS),
      color,
      shadow,
      fontHeight,
      extraAttributes: this.extraAttributes(element, FONT_READERS, ["name", "virtual", "inherits"]),
      extraChildren,
    };
  }

  private fontFamily(element: XmlElement): FontFamilyDefinition {
    this.checkAttributes(element, ["name", "virtual"]);
    const members = elementChildren(element).flatMap((member) => {
      if (member.name !== "Member") {
        this.unrecognisedElement(member);
        return [];
      }
      this.checkAttributes(member, ["alphabet"]);
      const alphabet = member.attributes.get("alphabet");
      const fonts = elementChildren(member).filter((child) => {
        if (child.name === "Font") return true;
        this.unrecognisedElement(child);
        return false;
      });
      const [font] = fonts;
      if (alphabet === undefined || font === undefined) {
        this.problem(member, "<Member> needs an alphabet attribute and a <Font>");
        return [];
      }
      return [{ alphabet, font: this.font(font) }];
    });
    return { kind: "fontFamily", at: this.at(element), name: element.attributes.get("name") ?? null, virtual: this.flag(element, "virtual"), members };
  }

  private animationGroup(element: XmlElement): AnimationGroupDefinition {
    this.checkAttributes(element, ["name", "virtual", "inherits", "mixin", ...Object.keys(ANIMATION_GROUP_READERS)]);
    const keyValues: KeyValueDefinition[] = [];
    const scripts: ScriptDefinition[] = [];
    const animations: AnimationDefinition[] = [];
    for (const child of elementChildren(element)) {
      if (child.name === "KeyValues") keyValues.push(...this.keyValues(child));
      else if (child.name === "Scripts") scripts.push(...this.scripts(child));
      else if (ANIMATION_TYPES.has(child.name)) animations.push(this.animation(child));
      else this.unrecognisedElement(child);
    }
    return {
      kind: "animationGroup",
      at: this.at(element),
      name: element.attributes.get("name") ?? null,
      virtual: this.flag(element, "virtual"),
      inherits: list(element.attributes.get("inherits")),
      mixins: list(element.attributes.get("mixin")),
      properties: this.properties(element, ANIMATION_GROUP_READERS),
      keyValues,
      scripts,
      animations,
    };
  }

  private animation(element: XmlElement): AnimationDefinition {
    this.checkAttributes(element, ["name", ...Object.keys(ANIMATION_READERS)]);
    const keyValues: KeyValueDefinition[] = [];
    const scripts: ScriptDefinition[] = [];
    let origin: AnimationOrigin | null = null;
    for (const child of elementChildren(element)) {
      if (child.name === "KeyValues") keyValues.push(...this.keyValues(child));
      else if (child.name === "Scripts") scripts.push(...this.scripts(child));
      else if (child.name === "Origin") origin = this.origin(child);
      else this.unrecognisedElement(child);
    }
    return {
      kind: "animation",
      type: element.name,
      at: this.at(element),
      name: element.attributes.get("name") ?? null,
      properties: this.properties(element, ANIMATION_READERS),
      origin,
      keyValues,
      scripts,
    };
  }

  private origin(element: XmlElement): AnimationOrigin {
    this.checkAttributes(element, ["point"]);
    let offset: Dimension = { x: null, y: null };
    for (const child of elementChildren(element)) {
      if (child.name === "Offset") offset = this.dimension(child);
      else this.unrecognisedElement(child);
    }
    return { point: element.attributes.get("point") ?? "CENTER", x: offset.x ?? 0, y: offset.y ?? 0 };
  }

  private properties<V>(element: XmlElement, readers: PropertyReaders<V>): Partial<V> {
    const properties: Partial<V> = {};
    for (const key in readers) {
      const raw = element.attributes.get(key);
      if (raw === undefined) continue;
      const value = readers[key](raw);
      if (value === null) this.problem(element, `Invalid value "${raw}" for attribute ${key} of <${element.name}>`);
      else properties[key] = value;
    }
    return properties;
  }

  private extraAttributes<V>(element: XmlElement, readers: PropertyReaders<V>, structural: readonly string[]): Map<string, string> {
    const extra = new Map<string, string>();
    for (const [attribute, value] of element.attributes) {
      if (structural.includes(attribute) || Object.hasOwn(readers, attribute)) continue;
      extra.set(attribute, value);
      this.unrecognisedAttribute(element, attribute);
    }
    return extra;
  }

  private flag(element: XmlElement, attribute: string): boolean {
    const raw = element.attributes.get(attribute);
    if (raw === undefined) return false;
    const value = flag(raw);
    if (value === null) this.problem(element, `Invalid value "${raw}" for attribute ${attribute} of <${element.name}>`);
    return value ?? false;
  }

  private number(element: XmlElement, attribute: string): number | null {
    const raw = element.attributes.get(attribute);
    if (raw === undefined) return null;
    const value = number(raw);
    if (value === null) this.problem(element, `Invalid value "${raw}" for attribute ${attribute} of <${element.name}>`);
    return value;
  }

  private checkAttributes(element: XmlElement, known: readonly string[]): void {
    for (const attribute of element.attributes.keys()) {
      if (!known.includes(attribute)) this.unrecognisedAttribute(element, attribute);
    }
  }

  private unrecognisedAttribute(element: XmlElement, attribute: string): void {
    this.unrecognised.push({ element: element.name, attribute, file: this.file, line: element.line });
  }

  private unrecognisedElement(element: XmlElement): void {
    this.unrecognised.push({ element: element.name, attribute: null, file: this.file, line: element.line });
  }

  private problem(element: XmlElement, message: string): void {
    this.problems.push({ message: `${this.file}:${element.line}: ${message}`, file: this.file, line: element.line });
  }

  private at(element: XmlElement): SourceLocation {
    return { file: this.file, line: element.line };
  }
}

/**
 * Reads a parsed `<Ui>` document into definitions. Anything that is not
 * well-formed UI XML (a missing required attribute, a value of the wrong
 * type, a root other than `<Ui>`) is reported in `problems` and skipped;
 * elements and attributes the reader does not model are listed in
 * `unrecognised`, and object-level ones are also kept on the definition.
 */
export function readUi(document: XmlDocument): UiReadResult {
  const reader = new Reader(document.file);
  const { root } = document;
  if (root.name !== "Ui") {
    reader.problems.push({ message: `${document.file}:${root.line}: Expected a <Ui> root element, found <${root.name}>`, file: document.file, line: root.line });
    return { ui: { file: document.file, entries: [] }, problems: reader.problems, unrecognised: reader.unrecognised };
  }
  const entries = reader.entries(root);
  return { ui: { file: document.file, entries }, problems: reader.problems, unrecognised: reader.unrecognised };
}
