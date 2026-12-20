import { access, mkdir, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

export const LISTFILE_URL =
  "https://github.com/wowdev/wow-listfile/releases/latest/download/community-listfile.csv";

const INTERFACE_CODE_ROOTS = [
  /^interface\/addons\/blizzard_[^/]+\//,
  /^interface\/framexml\//,
  /^interface\/sharedxml\//,
  /^interface\/gluexml\//,
];
const INTERFACE_CODE_EXTENSIONS = /\.(lua|xml|toc)$/;
const FONT_FILE = /^fonts\/[^/]+\.(ttf|otf)$/;
const TEXTURE_FILE = /\.blp$/;
const ESCAPING_PATH = /(^|\/)\.\.?(\/|$)|^\/|\\|:/;

export function parseListfile(text: string): Map<number, string> {
  const names = new Map<number, string>();
  let start = 0;
  while (start < text.length) {
    let end = text.indexOf("\n", start);
    if (end === -1) {
      end = text.length;
    }
    const separator = text.indexOf(";", start);
    if (separator !== -1 && separator < end) {
      const name = text.slice(separator + 1, end).trim();
      if (!ESCAPING_PATH.test(name)) {
        names.set(Number(text.slice(start, separator)), name);
      }
    }
    start = end + 1;
  }
  return names;
}

export function isInterfaceCode(path: string): boolean {
  return INTERFACE_CODE_EXTENSIONS.test(path) && INTERFACE_CODE_ROOTS.some((root) => root.test(path));
}

export function isFont(path: string): boolean {
  return FONT_FILE.test(path);
}

export function isTexture(path: string): boolean {
  return TEXTURE_FILE.test(path);
}

export function normalizeGamePath(path: string): string {
  return path.replaceAll("\\", "/").toLowerCase();
}

export async function ensureListfile(cachePath: string, onDownload: () => void): Promise<void> {
  const cached = await access(cachePath).then(
    () => true,
    () => false,
  );
  if (cached) {
    return;
  }
  onDownload();
  await mkdir(dirname(cachePath), { recursive: true });
  const response = await fetch(LISTFILE_URL);
  if (!response.ok) {
    throw new Error(`Listfile download failed: HTTP ${response.status} from ${LISTFILE_URL}`);
  }
  const partial = `${cachePath}.partial`;
  await writeFile(partial, Buffer.from(await response.arrayBuffer()));
  await rename(partial, cachePath);
}
