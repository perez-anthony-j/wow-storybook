import { z } from "zod";

/**
 * Rectangle in WoW UI units, origin at the bottom-left of the screen,
 * matching the values `Region:GetRect()` returns in the client.
 */
export const RectSchema = z.object({
  left: z.number(),
  bottom: z.number(),
  width: z.number(),
  height: z.number(),
});
export type Rect = z.infer<typeof RectSchema>;

export const AnchorPointSchema = z.enum([
  "TOPLEFT",
  "TOP",
  "TOPRIGHT",
  "LEFT",
  "CENTER",
  "RIGHT",
  "BOTTOMLEFT",
  "BOTTOM",
  "BOTTOMRIGHT",
]);
export type AnchorPoint = z.infer<typeof AnchorPointSchema>;

export const FrameStrataSchema = z.enum([
  "WORLD",
  "BACKGROUND",
  "LOW",
  "MEDIUM",
  "HIGH",
  "DIALOG",
  "FULLSCREEN",
  "FULLSCREEN_DIALOG",
  "TOOLTIP",
]);
export type FrameStrata = z.infer<typeof FrameStrataSchema>;

export const DrawLayerSchema = z.enum(["BACKGROUND", "BORDER", "ARTWORK", "OVERLAY", "HIGHLIGHT"]);
export type DrawLayer = z.infer<typeof DrawLayerSchema>;

/**
 * One `SetPoint` call. `relativeTo` is the id of another node in the same
 * snapshot, or null when the anchor is relative to the screen.
 */
export const AnchorSchema = z.object({
  point: AnchorPointSchema,
  relativeTo: z.number().int().nullable(),
  relativePoint: AnchorPointSchema,
  x: z.number(),
  y: z.number(),
});
export type Anchor = z.infer<typeof AnchorSchema>;

export const ColorSchema = z.object({ r: z.number(), g: z.number(), b: z.number(), a: z.number() });
export type Color = z.infer<typeof ColorSchema>;

export const PointSchema = z.object({ x: z.number(), y: z.number() });

/**
 * Endpoints of a Line region in screen UI units, bottom-left origin.
 */
export const LineGeometrySchema = z.object({
  start: PointSchema,
  end: PointSchema,
  thickness: z.number(),
});
export type LineGeometry = z.infer<typeof LineGeometrySchema>;

/**
 * Whose code created a node, or showed it. `client` is the client's own
 * code and the engine itself, `fake` a shipped fake or one of the addon's
 * `stories/fakes`, `story` the story script, `addon` the previewed addon
 * (libraries embedded in its folder included) and `dependency` an addon it
 * depends on. `addon` names the addon for `addon` and `dependency`, and is
 * null otherwise.
 */
export const NodeOwnerSchema = z.object({
  kind: z.enum(["client", "fake", "story", "dependency", "addon"]),
  addon: z.string().nullable(),
});
export type NodeOwner = z.infer<typeof NodeOwnerSchema>;

export const BlendModeSchema = z.enum(["DISABLE", "BLEND", "ALPHAKEY", "ADD", "MOD"]);
export type BlendMode = z.infer<typeof BlendModeSchema>;

export const WrapModeSchema = z.enum(["CLAMP", "REPEAT", "MIRROR", "CLAMPTOBLACK", "CLAMPTOBLACKADDITIVE", "CLAMPTOWHITE"]);
export type WrapMode = z.infer<typeof WrapModeSchema>;

/**
 * A frame or region after layout. `rect` is null when the anchors do not
 * resolve to a rectangle, which the client reports as a nil `GetRect()`.
 * `shown` is the node's own flag; `visible` also requires every ancestor to
 * be shown. `objectType` is the client's `GetObjectType()` value. `alpha` is
 * the effective alpha, already multiplied through the ancestors. A texture
 * has at most one of `texture` (file path or file data ID), `atlas` (atlas
 * name) and `colorTexture` (solid colour), except that an atlas the client
 * data holds also sets `texture` to its sheet's file data ID and
 * `texCoords` to its rectangle. For a FontString, `font` and `fontFlags` are
 * the path and flags given to `SetFont`, and `stringWidth` and `stringHeight`
 * are the size of the rendered text in screen UI units, which can be smaller
 * than `rect`. `texCoords` is the eight-value form in the
 * order upper-left, lower-left, upper-right, lower-right, each as x then y.
 * The optional texture fields are what `GetHorizTile`, `GetVertTile`, the
 * wrap modes given to `SetTexture`, `GetBlendMode`, `GetDesaturation` and
 * `GetRotation` (radians, counter-clockwise) report; absent means the
 * client default: no tiling, `CLAMP`, `BLEND`, 0 and 0.
 *
 * `owner` is whose code was running when the node was created: of the code
 * on the Lua call stack and the addon whose files the host was loading, the
 * highest ranked, in the order addon, dependency (the innermost of
 * several), story, fake, client. A node created by client code alone
 * takes its parent's owner when that is not `client`. Reparenting does not
 * change it. `shownBy` is set on a `client` or `fake` frame whose shown
 * flag was last turned on by non-client code, and names that code. Both are
 * absent in snapshots from producers that do not record them.
 */
export const FrameNodeSchema = z.object({
  id: z.number().int(),
  name: z.string().nullable(),
  objectType: z.string(),
  parentId: z.number().int().nullable(),
  rect: RectSchema.nullable(),
  anchors: z.array(AnchorSchema),
  shown: z.boolean(),
  visible: z.boolean(),
  alpha: z.number(),
  effectiveScale: z.number(),
  strata: FrameStrataSchema.nullable(),
  level: z.number().int().nullable(),
  drawLayer: DrawLayerSchema.nullable(),
  subLevel: z.number().int().nullable(),
  clipsChildren: z.boolean(),
  mouseEnabled: z.boolean(),
  text: z.string().nullable(),
  textColor: ColorSchema.nullable(),
  font: z.string().nullable(),
  fontHeight: z.number().nullable(),
  fontFlags: z.string().nullable(),
  stringWidth: z.number().nullable(),
  stringHeight: z.number().nullable(),
  justifyH: z.enum(["LEFT", "CENTER", "RIGHT"]).nullable(),
  justifyV: z.enum(["TOP", "MIDDLE", "BOTTOM"]).nullable(),
  texture: z.string().nullable(),
  atlas: z.string().nullable(),
  colorTexture: ColorSchema.nullable(),
  texCoords: z
    .tuple([z.number(), z.number(), z.number(), z.number(), z.number(), z.number(), z.number(), z.number()])
    .nullable(),
  vertexColor: ColorSchema.nullable(),
  line: LineGeometrySchema.nullable(),
  horizTile: z.boolean().optional(),
  vertTile: z.boolean().optional(),
  horizWrap: WrapModeSchema.optional(),
  vertWrap: WrapModeSchema.optional(),
  blendMode: BlendModeSchema.optional(),
  desaturation: z.number().optional(),
  rotation: z.number().optional(),
  owner: NodeOwnerSchema.optional(),
  shownBy: NodeOwnerSchema.optional(),
});
export type FrameNode = z.infer<typeof FrameNodeSchema>;

/**
 * Flat list of every node, parents before children. The screen itself is not
 * a node; `screen` gives its size in UI units.
 */
export const FrameSnapshotSchema = z.object({
  screen: z.object({ width: z.number(), height: z.number() }),
  nodes: z.array(FrameNodeSchema),
});
export type FrameSnapshot = z.infer<typeof FrameSnapshotSchema>;

export const LuaErrorSchema = z.object({
  message: z.string(),
  file: z.string().nullable(),
  line: z.number().int().nullable(),
  call: z.string().nullable(),
  stack: z.string().nullable(),
  phase: z.enum(["load", "event", "story", "script", "timer"]),
});
export type LuaErrorRecord = z.infer<typeof LuaErrorSchema>;

/**
 * Something in the addon the tool does not implement, as opposed to
 * something wrong with the addon. Entries with the same `what`, `file` and
 * `line` are collapsed into one with `count` set to how often it occurred.
 */
export const NotModelledSchema = z.object({
  what: z.string(),
  file: z.string().nullable(),
  line: z.number().int().nullable(),
  count: z.number().int().positive(),
});
export type NotModelled = z.infer<typeof NotModelledSchema>;

/**
 * What loading the client's own addons before the previewed addon produced:
 * the client addons loaded, in order, and the errors and unmodelled things
 * that came from their code alone. They are kept apart from the addon's.
 */
export const ClientCodeSchema = z.object({
  addons: z.array(z.string()),
  errors: z.array(LuaErrorSchema),
  notModelled: z.array(NotModelledSchema),
});
export type ClientCode = z.infer<typeof ClientCodeSchema>;

export const OverlapSchema = z.object({
  a: z.number().int(),
  b: z.number().int(),
  intersection: RectSchema,
});
export type Overlap = z.infer<typeof OverlapSchema>;

export const ClippedSchema = z.object({
  node: z.number().int(),
  clippedBy: z.number().int().nullable(),
  visibleRect: RectSchema.nullable(),
});
export type Clipped = z.infer<typeof ClippedSchema>;

/**
 * A top-level window of the previewed addon: a visible frame that the
 * addon or its story created, or a client frame such code showed, whose
 * parent is UIParent or none. `rect` is the area its image covers: the
 * frame and its visible descendants, each cut to its clipping ancestors,
 * plus a margin, held to the screen.
 */
export const PreviewWindowSchema = z.object({
  id: z.number().int(),
  rect: RectSchema,
});
export type PreviewWindow = z.infer<typeof PreviewWindowSchema>;

/** One image the preview wrote, of the window `window`, or of the whole screen when it is null. */
export const PreviewImageSchema = z.object({
  path: z.string(),
  window: z.number().int().nullable(),
  rect: RectSchema,
});
export type PreviewImage = z.infer<typeof PreviewImageSchema>;

/**
 * Which nodes a report covers. With `kind` "addon" the snapshot holds the
 * nodes the previewed addon and its story created, the visible nodes of its
 * dependencies, and the visible client nodes that such code showed or that
 * sit inside such a frame, plus the ancestors of all of these, whose ids
 * are in `context`; `leftOut` counts the nodes left out by owner, fakes
 * counting as client. With "full" the snapshot holds every node.
 */
export const ReportScopeSchema = z.object({
  kind: z.enum(["addon", "full"]),
  context: z.array(z.number().int()),
  leftOut: z.object({ client: z.number().int(), dependency: z.number().int() }),
});
export type ReportScope = z.infer<typeof ReportScopeSchema>;

/**
 * What the agent command returns alongside the screenshot. `clippedBy` is
 * null when a node extends past the screen rather than a clipping ancestor.
 * `windows` are the addon's top-level windows, largest first, and
 * `attached` the visible frames the addon created whose parent is a client
 * frame other than UIParent, such as a minimap button; `images` are the
 * image files written. Overlaps, clipped and unresolved nodes are those of
 * `scope`.
 */
/** A texture the preview could not load, and the server's or the decoder's reason. */
export const TextureFailureSchema = z.object({ texture: z.string(), reason: z.string() });
export type TextureFailure = z.infer<typeof TextureFailureSchema>;

export const LayoutReportSchema = z.object({
  schemaVersion: z.literal(1),
  addon: z.string(),
  story: z.string(),
  clientBuild: z.string().nullable(),
  snapshot: FrameSnapshotSchema,
  overlaps: z.array(OverlapSchema),
  clipped: z.array(ClippedSchema),
  unresolved: z.array(z.number().int()),
  errors: z.array(LuaErrorSchema),
  notModelled: z.array(NotModelledSchema),
  client: ClientCodeSchema.optional(),
  scope: ReportScopeSchema.optional(),
  windows: z.array(PreviewWindowSchema).optional(),
  attached: z.array(z.number().int()).optional(),
  images: z.array(PreviewImageSchema).optional(),
  textureFailures: z.array(TextureFailureSchema).optional(),
});
export type LayoutReport = z.infer<typeof LayoutReportSchema>;

/**
 * One frame as measured inside the game client. `path` identifies the frame
 * across the client and the preview: the global name when it has one,
 * otherwise the nearest named ancestor followed by one segment per level:
 * `c<N>` for the Nth entry of `GetChildren()` and `r<N>` for the Nth entry of
 * `GetRegions()`, both 1-based, for example `MyAddonFrame.c2.r1`. Rectangles
 * are in screen UI units. `rect` is null when the client would not report one.
 */
export const RecordedFrameSchema = z.object({
  path: z.string(),
  objectType: z.string(),
  rect: RectSchema.nullable(),
  shown: z.boolean(),
});
export type RecordedFrame = z.infer<typeof RecordedFrameSchema>;

export const RecordingSchema = z.object({
  schemaVersion: z.literal(1),
  addon: z.string(),
  story: z.string(),
  clientBuild: z.string(),
  interfaceVersion: z.number().int(),
  screen: z.object({ width: z.number(), height: z.number() }),
  uiScale: z.number(),
  frames: z.array(RecordedFrameSchema),
});
export type Recording = z.infer<typeof RecordingSchema>;

export const LayoutDifferenceSchema = z.object({
  path: z.string(),
  kind: z.enum(["moved", "resized", "missing-in-preview", "missing-in-game", "unknown-in-game"]),
  recorded: RectSchema.nullable(),
  preview: RectSchema.nullable(),
  delta: z.object({ left: z.number(), bottom: z.number(), width: z.number(), height: z.number() }).nullable(),
});
export type LayoutDifference = z.infer<typeof LayoutDifferenceSchema>;

export const STORY_DIRECTORY = "stories";
export const STORY_FILE_SUFFIX = ".story.lua";
export const ADDON_FAKES_DIRECTORY = "stories/fakes";
/** Path prefix under which `AddonFiles` exposes the fakes the tool ships. */
export const SHIPPED_FAKES_DIRECTORY = "__fakes__";
/**
 * Path prefix under which `AddonFiles` exposes the client's own addons from
 * extracted client data, one folder per addon with its name lower-cased as
 * the extractor writes it, for example `__client__/blizzard_sharedxml/`.
 */
export const CLIENT_ADDONS_DIRECTORY = "__client__";
export const DEFAULT_SCREEN = { width: 1365.33, height: 768 } as const;
export const DEFAULT_LAYOUT_TOLERANCE = 0.5;

/**
 * A value that crosses between Lua and the host. Tables arrive as opaque
 * references so identity survives a round trip.
 */
export type LuaValue = null | boolean | number | string | LuaTableRef | LuaFunctionRef;
export interface LuaTableRef {
  readonly kind: "table";
}
export interface LuaFunctionRef {
  readonly kind: "function";
}

export type HostFunction = (...args: LuaValue[]) => LuaValue[] | LuaValue | void;

export interface LuaCallResult {
  ok: boolean;
  values: LuaValue[];
  error: Omit<LuaErrorRecord, "phase"> | null;
}

/**
 * The Lua 5.1 runtime the engine codes against. `getField`, `setField`,
 * `getGlobal` and `setGlobal` are raw accesses that skip metamethods. `run` compiles and executes
 * a chunk with `chunkName` as the name shown in error messages, passing
 * `args` as the chunk's varargs. Errors are returned, never thrown.
 */
export interface LuaRuntime {
  run(source: string, chunkName: string, args?: LuaValue[]): LuaCallResult;
  call(fn: LuaFunctionRef, args?: LuaValue[]): LuaCallResult;
  getGlobal(name: string): LuaValue;
  setGlobal(name: string, value: LuaValue): void;
  createTable(): LuaTableRef;
  getField(table: LuaTableRef, key: string | number): LuaValue;
  setField(table: LuaTableRef, key: string | number, value: LuaValue): void;
  /**
   * `table[key]` through metamethods, inside a protected call.
   */
  index(table: LuaTableRef, key: string | number): LuaCallResult;
  /**
   * `table[key] = value` through metamethods, inside a protected call.
   */
  assign(table: LuaTableRef, key: string | number, value: LuaValue): LuaCallResult;
  createFunction(name: string, fn: HostFunction): LuaFunctionRef;
  setMetatable(table: LuaTableRef, metatable: LuaTableRef): void;
  close(): void;
}

/**
 * Read access to addon and client-data files, by path relative to the
 * AddOns directory (for example `MyAddon/MyAddon.toc`). The browser page
 * implements this over HTTP, tests over memory. `list` returns every file
 * path under a directory prefix.
 */
export interface AddonFiles {
  readText(path: string): Promise<string | null>;
  list(prefix: string): Promise<string[]>;
}

/**
 * What one run of a story produces. `story` is null when the addon was
 * loaded without a story script. `client` is present when the client's own
 * addons were loaded first.
 */
export const PreviewResultSchema = z.object({
  addon: z.string(),
  story: z.string().nullable(),
  snapshot: FrameSnapshotSchema,
  errors: z.array(LuaErrorSchema),
  notModelled: z.array(NotModelledSchema),
  client: ClientCodeSchema.optional(),
});
export type PreviewResult = z.infer<typeof PreviewResultSchema>;
export * from "./apiDocs.ts";
export * from "./clientTables.ts";
export * from "./blp.ts";
export * from "./toc.ts";
