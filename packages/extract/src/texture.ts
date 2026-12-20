import { Blp, BLP_IMAGE_FORMAT } from "@wowserhq/format";
import { access, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { ArchiveReader } from "./casc.ts";
import { TextureUnavailableError } from "./errors.ts";
import { normalizeGamePath } from "./listfile.ts";
import { readManifest } from "./manifest.ts";
import { encodePng } from "./png.ts";

export const TEXTURE_INDEX_FILE = "texture-index.json";

export interface ExtractedTexture {
  path: string;
  file: string;
  cached: boolean;
}

export function decodeBlp(blp: Uint8Array): { width: number; height: number; rgba: Uint8Array } {
  const bytes = Uint8Array.from(blp).buffer;
  const image = new Blp().load(bytes).getImage(0, BLP_IMAGE_FORMAT.IMAGE_ABGR8888);
  return { width: image.width, height: image.height, rgba: image.data };
}

function texturePathKey(texturePath: string): string {
  const path = normalizeGamePath(texturePath);
  return path.endsWith(".blp") ? path : `${path}.blp`;
}

async function planFor(manifestDir: string, texturePath: string): Promise<ExtractedTexture> {
  const path = texturePathKey(texturePath);
  const file = join(manifestDir, "textures", `${path.slice(0, -4)}.png`);
  const cached = await access(file).then(
    () => true,
    () => false,
  );
  return { path, file, cached };
}

async function materialize(manifestDir: string, plans: readonly ExtractedTexture[]): Promise<void> {
  if (plans.length === 0) {
    return;
  }
  const manifest = await readManifest(manifestDir);
  const index: Record<string, number> = JSON.parse(await readFile(join(manifestDir, TEXTURE_INDEX_FILE), "utf8"));
  const reader = await ArchiveReader.open(manifest.installDir, manifest.product);
  try {
    for (const plan of plans) {
      const fileDataId = index[plan.path];
      if (fileDataId === undefined) {
        throw new TextureUnavailableError(plan.path, "not in the texture index of this client build");
      }
      const blp = reader.read(fileDataId);
      if (blp === null) {
        throw new TextureUnavailableError(plan.path, "the archive could not read it (missing locally or encrypted)");
      }
      const { width, height, rgba } = decodeBlp(blp);
      await mkdir(dirname(plan.file), { recursive: true });
      const partial = `${plan.file}.partial`;
      await writeFile(partial, encodePng(width, height, rgba));
      await rename(partial, plan.file);
    }
  } finally {
    reader.close();
  }
}

export async function extractTextures(
  manifestDir: string,
  texturePaths: readonly string[],
): Promise<ExtractedTexture[]> {
  const plans = await Promise.all(texturePaths.map((path) => planFor(manifestDir, path)));
  await materialize(
    manifestDir,
    plans.filter((plan) => !plan.cached),
  );
  return plans;
}

export async function extractTexture(manifestDir: string, texturePath: string): Promise<ExtractedTexture> {
  const plan = await planFor(manifestDir, texturePath);
  await materialize(manifestDir, plan.cached ? [] : [plan]);
  return plan;
}
