import type { XmlElement } from "./parser.ts";

/** Where a definition starts: the file and the 1-based line of its tag. */
export interface SourceLocation {
  readonly file: string;
  readonly line: number;
}

/**
 * A problem found while reading, resolving or planning UI XML. `message`
 * starts with `file:line:` except when the XML file given to the planner
 * cannot be opened, where `file` and `line` are null.
 */
export interface XmlProblem {
  readonly message: string;
  readonly file: string | null;
  readonly line: number | null;
}

/**
 * An element or attribute the reader does not model, as the client reports in
 * its `FrameXML.log`. `attribute` is null for an element.
 */
export interface UnrecognisedXml {
  readonly element: string;
  readonly attribute: string | null;
  readonly file: string;
  readonly line: number;
}

/** A `<Size>`-like pair. A null axis was not given. */
export interface Dimension {
  readonly x: number | null;
  readonly y: number | null;
}

export interface Insets {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

/** `<Color r= g= b= a=>`, or `<Color color="NAME">` naming a global color object. */
export type ColorDefinition =
  | { readonly kind: "rgba"; readonly r: number; readonly g: number; readonly b: number; readonly a: number }
  | { readonly kind: "named"; readonly name: string };

/** `<TexCoords left= right= top= bottom=>`, or the eight-value `ULx`..`LRy` form in upper-left, lower-left, upper-right, lower-right order. */
export type TexCoordsDefinition =
  | { readonly kind: "rect"; readonly left: number; readonly right: number; readonly top: number; readonly bottom: number }
  | { readonly kind: "corners"; readonly values: readonly [number, number, number, number, number, number, number, number] };

export interface ShadowDefinition {
  readonly color: ColorDefinition | null;
  readonly offset: Dimension | null;
}

export interface GradientDefinition {
  readonly orientation: string;
  readonly min: ColorDefinition | null;
  readonly max: ColorDefinition | null;
}

/** One `<Anchor>`. The offset comes from `x`/`y` or a nested `<Offset>`, 0 when absent. */
export interface AnchorDefinition {
  readonly point: string;
  readonly relativeTo: string | null;
  readonly relativeKey: string | null;
  readonly relativePoint: string | null;
  readonly x: number;
  readonly y: number;
  readonly at: SourceLocation;
}

/** One `<KeyValue>`, uninterpreted. `type` is null when the attribute is absent, which the client reads as a string. */
export interface KeyValueDefinition {
  readonly key: string;
  readonly value: string;
  readonly type: string | null;
  readonly keyType: string | null;
  readonly at: SourceLocation;
}

/** One `<Attribute>` under `<Attributes>`, uninterpreted. */
export interface FrameAttributeDefinition {
  readonly name: string;
  readonly value: string;
  readonly type: string | null;
  readonly at: SourceLocation;
}

/** One thing a script handler does: run an inline body, call `self:<method>(...)`, or call the global function `<name>`. */
export type ScriptAction =
  | { readonly kind: "body"; readonly source: string; readonly at: SourceLocation }
  | { readonly kind: "method"; readonly name: string; readonly at: SourceLocation }
  | { readonly kind: "function"; readonly name: string; readonly at: SourceLocation };

/**
 * One handler under `<Scripts>`. As read, `actions` holds at most one action
 * and `inherit` is the element's `inherit` attribute. After resolution
 * `inherit` is null and `actions` lists everything the handler runs, in order.
 */
export interface ScriptDefinition {
  readonly handler: string;
  readonly inherit: "prepend" | "append" | null;
  readonly actions: readonly ScriptAction[];
  readonly at: SourceLocation;
}

/**
 * What frames, textures and font strings have in common. `type` is the
 * element name (`Button`, `Texture`, `MaskTexture`, a custom intrinsic...).
 * `inherits`, `mixins` and `secureMixins` are the comma-separated lists of
 * their attributes, in order. `extraAttributes` holds every attribute the
 * reader has no typed field for, verbatim. `animations` holds the
 * `<AnimationGroup>` elements under `<Animations>`; `extraChildren` holds
 * child elements the reader does not model.
 */
export interface ObjectDefinition {
  readonly type: string;
  readonly at: SourceLocation;
  readonly name: string | null;
  readonly virtual: boolean;
  readonly inherits: readonly string[];
  readonly mixins: readonly string[];
  readonly secureMixins: readonly string[];
  readonly extraAttributes: ReadonlyMap<string, string>;
  readonly size: Dimension | null;
  readonly anchors: readonly AnchorDefinition[];
  readonly keyValues: readonly KeyValueDefinition[];
  readonly scripts: readonly ScriptDefinition[];
  readonly animations: readonly XmlElement[];
  readonly extraChildren: readonly XmlElement[];
}

/** Attributes every frame, texture and font string accepts. */
export interface RegionValues {
  parentKey: string;
  parentArray: string;
  hidden: boolean;
  setAllPoints: boolean;
  alpha: number;
  scale: number;
  ignoreParentAlpha: boolean;
  ignoreParentScale: boolean;
}

/** Frame attributes, for every frame type. Values are kept as written for enumerations such as `frameStrata`. */
export interface FrameValues extends RegionValues {
  parent: string;
  id: number;
  text: string;
  frameStrata: string;
  frameLevel: number;
  drawLayer: string;
  useParentLevel: boolean;
  fixedFrameStrata: boolean;
  fixedFrameLevel: boolean;
  toplevel: boolean;
  enableMouse: boolean;
  enableMouseClicks: boolean;
  enableMouseMotion: boolean;
  enableKeyboard: boolean;
  propagateMouseInput: string;
  movable: boolean;
  resizable: boolean;
  clampedToScreen: boolean;
  clipChildren: boolean;
  flattenRenderLayers: boolean;
  dontSavePosition: boolean;
  registerForClicks: string;
  registerForDrag: string;
  motionScriptsWhileDisabled: boolean;
  hyperlinksEnabled: boolean;
  autoFocus: boolean;
  multiLine: boolean;
  numeric: boolean;
  password: boolean;
  letters: number;
  historyLines: number;
  orientation: string;
  minValue: number;
  maxValue: number;
  defaultValue: number;
  valueStep: number;
  obeyStepOnDrag: boolean;
  reverseFill: boolean;
  reverse: boolean;
  drawSwipe: boolean;
  drawEdge: boolean;
  drawBling: boolean;
  hideCountdownNumbers: boolean;
}

export interface TextureValues extends RegionValues {
  file: string;
  atlas: string;
  useAtlasSize: boolean;
  alphaMode: string;
  drawLayer: string;
  horizTile: boolean;
  vertTile: boolean;
  hWrapMode: string;
  vWrapMode: string;
  desaturated: boolean;
  snapToPixelGrid: boolean;
  texelSnappingBias: number;
  rotation: number;
  thickness: number;
}

export interface FontStringValues extends RegionValues {
  font: string;
  text: string;
  justifyH: string;
  justifyV: string;
  outline: string;
  monochrome: boolean;
  maxLines: number;
  wordwrap: boolean;
  nonspacewrap: boolean;
  indented: boolean;
  spacing: number;
}

export interface FontValues {
  font: string;
  height: number;
  outline: string;
  monochrome: boolean;
  justifyH: string;
  justifyV: string;
  spacing: number;
  fixedSize: boolean;
  filter: boolean;
}

export type FrameProperties = Partial<FrameValues>;
export type TextureProperties = Partial<TextureValues>;
export type FontStringProperties = Partial<FontStringValues>;
export type FontProperties = Partial<FontValues>;

/**
 * A child element naming one of a widget's own parts, keyed by element name
 * in {@link FrameDefinition.widgetChildren}: textures such as `NormalTexture`
 * or `ThumbTexture`, font strings such as `ButtonText`, font objects such as
 * `NormalFont style=`, colors such as `BarColor`, insets such as
 * `HitRectInsets` or `ViewInsets`, offsets such as `PushedTextOffset`, and `ScrollChild`.
 */
export type WidgetChild =
  | { readonly kind: "texture"; readonly definition: TextureDefinition }
  | { readonly kind: "fontString"; readonly definition: FontStringDefinition }
  | { readonly kind: "frame"; readonly definition: FrameDefinition }
  | { readonly kind: "font"; readonly style: string; readonly at: SourceLocation }
  | { readonly kind: "color"; readonly color: ColorDefinition }
  | { readonly kind: "insets"; readonly insets: Insets }
  | { readonly kind: "offset"; readonly offset: Dimension };

/**
 * A frame element of any widget type. `intrinsic` marks a definition that
 * declares a new element name, such as `<Frame name="ItemButton" intrinsic="true">`.
 */
export interface FrameDefinition extends ObjectDefinition {
  readonly kind: "frame";
  readonly intrinsic: boolean;
  readonly properties: FrameProperties;
  readonly layers: readonly LayerDefinition[];
  readonly frames: readonly FrameDefinition[];
  readonly frameAttributes: readonly FrameAttributeDefinition[];
  readonly widgetChildren: ReadonlyMap<string, WidgetChild>;
}

/**
 * A `Texture`, `MaskTexture` or `Line`. `color` is a solid color texture.
 * `maskedTextures` lists the `childKey` of each `<MaskedTexture>` of a mask.
 */
export interface TextureDefinition extends ObjectDefinition {
  readonly kind: "texture";
  readonly properties: TextureProperties;
  readonly color: ColorDefinition | null;
  readonly texCoords: TexCoordsDefinition | null;
  readonly gradient: GradientDefinition | null;
  readonly maskedTextures: readonly string[];
}

/**
 * A `FontString`. After resolution `fontObject` is the last inherited name
 * that is not a font string template, which the client treats as a font
 * object; it is null before resolution.
 */
export interface FontStringDefinition extends ObjectDefinition {
  readonly kind: "fontString";
  readonly properties: FontStringProperties;
  readonly color: ColorDefinition | null;
  readonly shadow: ShadowDefinition | null;
  readonly fontHeight: number | null;
  readonly fontObject: string | null;
}

export type RegionDefinition = TextureDefinition | FontStringDefinition;

/** One `<Layer>`. `level` defaults to `ARTWORK` and `subLevel` to 0. */
export interface LayerDefinition {
  readonly level: string;
  readonly subLevel: number;
  readonly regions: readonly RegionDefinition[];
  readonly at: SourceLocation;
}

/** A `<Font>`, at the top level or inside a `<FontFamily>` member. */
export interface FontDefinition {
  readonly kind: "font";
  readonly at: SourceLocation;
  readonly name: string | null;
  readonly virtual: boolean;
  readonly inherits: string | null;
  readonly properties: FontProperties;
  readonly color: ColorDefinition | null;
  readonly shadow: ShadowDefinition | null;
  readonly fontHeight: number | null;
  readonly extraAttributes: ReadonlyMap<string, string>;
  readonly extraChildren: readonly XmlElement[];
}

export interface FontFamilyMember {
  readonly alphabet: string;
  readonly font: FontDefinition;
}

export interface FontFamilyDefinition {
  readonly kind: "fontFamily";
  readonly at: SourceLocation;
  readonly name: string | null;
  readonly virtual: boolean;
  readonly members: readonly FontFamilyMember[];
}

/** A top-level `<AnimationGroup>`, kept as its element. */
export interface AnimationGroupDefinition {
  readonly kind: "animationGroup";
  readonly at: SourceLocation;
  readonly name: string | null;
  readonly virtual: boolean;
  readonly inherits: readonly string[];
  readonly element: XmlElement;
}

/** `<Script file=>`; `file` is as written, relative to the XML file. */
export interface ScriptFileEntry {
  readonly kind: "scriptFile";
  readonly file: string;
  readonly at: SourceLocation;
}

/** `<Script>` with an inline body. */
export interface InlineScriptEntry {
  readonly kind: "inlineScript";
  readonly source: string;
  readonly at: SourceLocation;
}

/** `<Include file=>`; `file` is as written, relative to the XML file. */
export interface IncludeEntry {
  readonly kind: "include";
  readonly file: string;
  readonly at: SourceLocation;
}

export type UiEntry =
  | ScriptFileEntry
  | InlineScriptEntry
  | IncludeEntry
  | FrameDefinition
  | RegionDefinition
  | FontDefinition
  | FontFamilyDefinition
  | AnimationGroupDefinition;

/** A `<Ui>` file: its top-level entries in document order, with `<ScopedModifier>` wrappers removed. */
export interface UiDocument {
  readonly file: string;
  readonly entries: readonly UiEntry[];
}
