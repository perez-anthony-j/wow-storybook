import type { AddonFiles, FrameSnapshot } from "@wow-storybook/contracts";
import { decodeTga } from "./tga.ts";

/** Where texture names are looked up: the addon folders the server reaches and the client's texture index. */
export interface TextureLookup {
  /** Every file under an addon folder, named as the texture path spells it, as `AddonFiles.list` reports them. */
  addonFiles(folder: string): Promise<readonly string[]>;
  /** The game path the texture index gives a file data ID, or null. */
  fileIdPath(id: number): Promise<string | null>;
}

/**
 * A texture file to fetch: `client` paths are relative to the extracted
 * client data, `addon` paths relative to the AddOns directory.
 */
export type TextureLocation = { kind: "client" | "addon"; path: string };

const ADDONS_PREFIX = "interface/addons/";
const TEXTURE_INDEX_FILE = "texture-index.json";
const EXTENSIONLESS_CANDIDATES = [".blp", ".tga"];
const EXTENSION = /\.[^./]*$/;

/**
 * Finds the file a `SetTexture` name refers to: a file data ID through the
 * texture index, a path under `Interface\AddOns\<folder>` in that addon's
 * files, and any other path among the client textures the extractor wrote
 * as PNG. Paths are matched without regard to case or slash direction.
 * Null when a file data ID is not in the index.
 */
export async function locateTexture(name: string, lookup: TextureLookup): Promise<TextureLocation | null> {
  const id = /^\d+$/.test(name) ? Number(name) : null;
  const spelled = id === null ? name.replaceAll("\\", "/") : await lookup.fileIdPath(id);
  if (spelled === null) return null;
  const gamePath = spelled.toLowerCase();
  if (gamePath.startsWith(ADDONS_PREFIX)) {
    const relative = gamePath.slice(ADDONS_PREFIX.length);
    const folder = spelled.slice(ADDONS_PREFIX.length).split("/")[0] ?? "";
    const files = new Map((await lookup.addonFiles(folder)).map((file) => [file.toLowerCase(), file]));
    const candidates = EXTENSION.test(relative) ? [relative] : EXTENSIONLESS_CANDIDATES.map((extension) => relative + extension);
    const found = candidates.map((candidate) => files.get(candidate)).find((file) => file !== undefined);
    if (found !== undefined) return { kind: "addon", path: found };
  }
  return { kind: "client", path: `textures/${gamePath.replace(EXTENSION, "")}.png` };
}

async function fetchTextureIndex(origin: string, token: string): Promise<ReadonlyMap<number, string>> {
  const response = await fetch(`${origin}/client/${TEXTURE_INDEX_FILE}?token=${token}`);
  if (!response.ok) return new Map();
  const index = (await response.json()) as Record<string, number>;
  return new Map(Object.entries(index).map(([path, id]) => [id, path]));
}

async function decodeTexture(location: TextureLocation, origin: string, token: string): Promise<ImageBitmap | null> {
  const encoded = location.path.split("/").map(encodeURIComponent).join("/");
  const response =
    location.kind === "client"
      ? await fetch(`${origin}/client/${encoded}?token=${token}`)
      : await fetch(`${origin}/addons/${encoded}`, { headers: { "x-preview-token": token } });
  if (!response.ok) return null;
  const extension = location.path.slice(location.path.lastIndexOf(".")).toLowerCase();
  if (extension === ".blp") return null;
  if (extension !== ".tga") return createImageBitmap(await response.blob());
  const { width, height, rgba } = decodeTga(new Uint8Array(await response.arrayBuffer()));
  return createImageBitmap(new ImageData(rgba, width, height));
}

/**
 * Fetches and decodes the image of every visible texture node in `snapshot`,
 * keyed by its `texture` value. Client textures come from the PNGs the
 * extractor wrote, addon textures from the addon route as TGA, PNG or JPEG.
 * A texture that is missing or does not decode is left out. The client's
 * texture index is fetched only when a node names a file data ID.
 */
export async function loadTextures(snapshot: FrameSnapshot, files: AddonFiles, origin: string, token: string): Promise<Map<string, ImageBitmap>> {
  const names = new Set(snapshot.nodes.flatMap((node) => (node.visible && node.colorTexture === null && node.texture !== null ? [node.texture] : [])));
  const listings = new Map<string, Promise<readonly string[]>>();
  let index: Promise<ReadonlyMap<number, string>> | null = null;
  const lookup: TextureLookup = {
    addonFiles(folder) {
      const listing = listings.get(folder) ?? files.list(`${folder}/`);
      listings.set(folder, listing);
      return listing;
    },
    async fileIdPath(id) {
      index ??= fetchTextureIndex(origin, token);
      return (await index).get(id) ?? null;
    },
  };
  const loaded = await Promise.allSettled(
    [...names].map(async (name) => {
      const location = await locateTexture(name, lookup);
      return [name, location === null ? null : await decodeTexture(location, origin, token)] as const;
    }),
  );
  const textures = new Map<string, ImageBitmap>();
  for (const result of loaded) {
    if (result.status === "fulfilled" && result.value[1] !== null) textures.set(result.value[0], result.value[1]);
  }
  return textures;
}
