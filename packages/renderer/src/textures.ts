import { decodeBlp, type AddonFiles, type FrameSnapshot, type TextureFailure } from "@wow-storybook/contracts";
import { decodeTga } from "./tga.ts";

/** Where texture names are looked up: the addon folders the server reaches. */
export interface TextureLookup {
  /** Every file under an addon folder, named as the texture path spells it, as `AddonFiles.list` reports them. */
  addonFiles(folder: string): Promise<readonly string[]>;
}

/**
 * A texture file to fetch: a client texture by game path or file data ID,
 * which the server resolves, or an addon file by its path relative to the
 * AddOns directory.
 */
export type TextureLocation = { kind: "client" | "addon"; path: string } | { kind: "clientId"; id: number };

const ADDONS_PREFIX = "interface/addons/";
const EXTENSIONLESS_CANDIDATES = [".blp", ".tga"];
const EXTENSION = /\.[^./]*$/;

/**
 * Finds the file a `SetTexture` name refers to: a path under
 * `Interface\AddOns\<folder>` in that addon's files, matched without regard
 * to case or slash direction, and otherwise the client texture with that
 * game path or file data ID.
 */
export async function locateTexture(name: string, lookup: TextureLookup): Promise<TextureLocation> {
  if (/^\d+$/.test(name)) return { kind: "clientId", id: Number(name) };
  const spelled = name.replaceAll("\\", "/");
  const gamePath = spelled.toLowerCase();
  if (gamePath.startsWith(ADDONS_PREFIX)) {
    const relative = gamePath.slice(ADDONS_PREFIX.length);
    const folder = spelled.slice(ADDONS_PREFIX.length).split("/")[0] ?? "";
    const files = new Map((await lookup.addonFiles(folder)).map((file) => [file.toLowerCase(), file]));
    const candidates = EXTENSION.test(relative) ? [relative] : EXTENSIONLESS_CANDIDATES.map((extension) => relative + extension);
    const found = candidates.map((candidate) => files.get(candidate)).find((file) => file !== undefined);
    if (found !== undefined) return { kind: "addon", path: found };
  }
  return { kind: "client", path: spelled };
}

function textureUrl(location: TextureLocation, origin: string): string {
  if (location.kind === "clientId") return `${origin}/client-texture?id=${location.id}`;
  if (location.kind === "client") return `${origin}/client-texture?path=${encodeURIComponent(location.path)}`;
  return `${origin}/addons/${location.path.split("/").map(encodeURIComponent).join("/")}`;
}

async function decodeTexture(location: TextureLocation, origin: string, token: string): Promise<ImageBitmap | null> {
  const response = await fetch(textureUrl(location, origin), { headers: { "x-preview-token": token } });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`answered ${response.status}: ${await response.text()}`);
  const extension = location.kind === "addon" ? location.path.slice(location.path.lastIndexOf(".")).toLowerCase() : ".png";
  if (extension !== ".tga" && extension !== ".blp") return createImageBitmap(await response.blob());
  const bytes = new Uint8Array(await response.arrayBuffer());
  const { width, height, rgba } = extension === ".tga" ? decodeTga(bytes) : decodeBlp(bytes);
  return createImageBitmap(new ImageData(new Uint8ClampedArray(rgba), width, height));
}

export interface LoadedTextures {
  images: Map<string, ImageBitmap>;
  failures: TextureFailure[];
}

/**
 * Fetches and decodes the image of every visible texture node in `snapshot`,
 * keyed by its `texture` value. Client textures come as PNG from the
 * server's client texture route, addon textures from the addon route as
 * BLP, TGA, PNG or JPEG. A texture that is missing or does not decode is
 * left out of `images`; one that fails other than by the server answering
 * 404 is listed in `failures` with the server's answer or the decode error.
 */
export async function loadTextures(snapshot: FrameSnapshot, files: AddonFiles, origin: string, token: string): Promise<LoadedTextures> {
  const names = new Set(snapshot.nodes.flatMap((node) => (node.visible && node.colorTexture === null && node.texture !== null ? [node.texture] : [])));
  const listings = new Map<string, Promise<readonly string[]>>();
  const lookup: TextureLookup = {
    addonFiles(folder) {
      const listing = listings.get(folder) ?? files.list(`${folder}/`);
      listings.set(folder, listing);
      return listing;
    },
  };
  const loaded = await Promise.all(
    [...names].map((texture) =>
      locateTexture(texture, lookup)
        .then((location) => decodeTexture(location, origin, token))
        .then(
          (image) => ({ texture, image, reason: null }),
          (error: unknown) => ({ texture, image: null, reason: error instanceof Error ? error.message : String(error) }),
        ),
    ),
  );
  const images = new Map<string, ImageBitmap>();
  const failures: TextureFailure[] = [];
  for (const { texture, image, reason } of loaded) {
    if (image !== null) images.set(texture, image);
    if (reason !== null) failures.push({ texture, reason });
  }
  return { images, failures };
}
