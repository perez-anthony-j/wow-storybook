import { z } from "zod";

export const GLOBAL_STRINGS_FILE = "global-strings.json";
export const UI_COLORS_FILE = "ui-colors.json";
export const API_DOCS_FILE = "api-docs.json";

/** The client's enUS global strings, from name to text. */
export const FileListSchema = z.array(z.string());
export const FileTextsSchema = z.record(z.string(), z.string());
export const GlobalStringsSchema = z.record(z.string(), z.string());
export type GlobalStrings = z.infer<typeof GlobalStringsSchema>;

/** One entry of the client's UI colour table, as `C_UIColor.GetColors` returns it. */
export const UiColorSchema = z.object({
  baseTag: z.string(),
  color: z.object({ r: z.number(), g: z.number(), b: z.number(), a: z.number() }),
});
export type UiColor = z.infer<typeof UiColorSchema>;

export const UiColorsSchema = z.array(UiColorSchema);

export const ATLASES_FILE = "atlases.json";

/**
 * One texture atlas: the file data ID and pixel size of the sheet it is cut
 * from, its pixel rectangle on that sheet, its size in UI units (`width`,
 * `height`, which `SetAtlas` with `useAtlasSize` applies), its size in sheet
 * pixels, and whether it tiles along each axis.
 */
export const AtlasSchema = z.object({
  file: z.number().int(),
  sheetWidth: z.number(),
  sheetHeight: z.number(),
  left: z.number(),
  right: z.number(),
  top: z.number(),
  bottom: z.number(),
  width: z.number(),
  height: z.number(),
  rawWidth: z.number(),
  rawHeight: z.number(),
  tilesHorizontally: z.boolean(),
  tilesVertically: z.boolean(),
});
export type Atlas = z.infer<typeof AtlasSchema>;

/** The client's atlases keyed by lower-case name. */
export const AtlasesSchema = z.record(z.string(), AtlasSchema);
export type Atlases = z.infer<typeof AtlasesSchema>;

/** The client's textures, from lower-case game path with its `.blp` extension to file data ID. */
export const TextureIndexSchema = z.record(z.string(), z.number().int());
export type TextureIndex = z.infer<typeof TextureIndexSchema>;
