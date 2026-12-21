import { z } from "zod";

export const ApiReturnSchema = z.object({
  name: z.string(),
  type: z.string(),
  nilable: z.boolean(),
  default: z.union([z.string(), z.number(), z.boolean()]).optional(),
});
export type ApiReturn = z.infer<typeof ApiReturnSchema>;

export const ApiFunctionSchema = z.object({
  name: z.string(),
  returns: z.array(ApiReturnSchema),
});
export type ApiFunction = z.infer<typeof ApiFunctionSchema>;

/**
 * Blizzard's API documentation reduced to what default stubs need. A
 * function `name` is its full global name, `C_Item.GetItemInfo` or a bare
 * global. `enums` maps each enumeration to its member values and `constants`
 * maps each constants table to its values.
 */
export const ApiDocsSchema = z.object({
  functions: z.array(ApiFunctionSchema),
  enums: z.record(z.string(), z.record(z.string(), z.number())),
  constants: z.record(z.string(), z.record(z.string(), z.union([z.string(), z.number(), z.boolean()]))),
});
export type ApiDocs = z.infer<typeof ApiDocsSchema>;
