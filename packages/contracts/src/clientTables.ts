import { z } from "zod";

export const GLOBAL_STRINGS_FILE = "global-strings.json";
export const UI_COLORS_FILE = "ui-colors.json";
export const API_DOCS_FILE = "api-docs.json";

/** The client's enUS global strings, from name to text. */
export const GlobalStringsSchema = z.record(z.string(), z.string());
export type GlobalStrings = z.infer<typeof GlobalStringsSchema>;

/** One entry of the client's UI colour table, as `C_UIColor.GetColors` returns it. */
export const UiColorSchema = z.object({
  baseTag: z.string(),
  color: z.object({ r: z.number(), g: z.number(), b: z.number(), a: z.number() }),
});
export type UiColor = z.infer<typeof UiColorSchema>;

export const UiColorsSchema = z.array(UiColorSchema);
