import { randomBytes, timingSafeEqual } from "node:crypto";
import type { Dirent } from "node:fs";
import { access, mkdir, readdir, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { createServer as createHttpServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, extname, isAbsolute, join, posix, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer as createViteServer } from "vite";
import type { ViteDevServer } from "vite";
import { CLIENT_ADDONS_DIRECTORY, SHIPPED_FAKES_DIRECTORY, TextureIndexSchema } from "@wow-storybook/contracts";
import { TEXTURE_INDEX_FILE } from "@wow-storybook/extract";
import { isWithin } from "./containment.ts";
import { dependencyFolders } from "./dependencies.ts";

const RENDERER_ROOT = fileURLToPath(new URL("../../renderer", import.meta.url));
const WORKSPACE_ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const FAKES_ROOT = fileURLToPath(new URL("../../fakes/lua", import.meta.url));
const CLIENT_CONTENT_TYPES: Record<string, string> = { ".ttf": "font/ttf", ".png": "image/png" };
const DEFAULT_ENTRY = "/src/entry.ts";
const CLIENT_CODE_DIRECTORY = join("Interface", "addons");
const CLIENT_CODE_FILE = /\.(?:lua|xml|toc)$/i;
const TEXTURES_DIRECTORY = "textures";
const FILE_DATA_ID = /^\d{1,10}$/;
const UNSAFE_GAME_PATH = /[\0:]|^\/|(^|\/)\.{0,2}(\/|$)/;
const EXTENSION = /\.[^./]*$/;

/**
 * Produces the PNG of a client texture on a cache miss. It is given only file
 * data IDs that the client data's texture index lists.
 */
export interface TextureSource {
  png(fileDataId: number): Promise<Uint8Array>;
  close(): Promise<void>;
}

export interface PreviewServerOptions {
  addonsRoot: string;
  /** Absolute path of the module the page loads instead of the renderer's own entry. */
  entry?: string;
  /**
   * Name of the folder under `addonsRoot` that is reachable, together with
   * the folders beside it that its dependency chain names (see
   * {@link dependencyFolders}); every other path is refused. Under a scope
   * the first path segment matches those folders without regard to case.
   */
  scope?: string;
  /** Extracted client data for one build; served read-only under `/client/`. */
  clientData?: string;
  /**
   * Decodes client textures that `clientData` has not cached yet, for the
   * `/client-texture` route; closed with the server. Without it only cached
   * textures are served.
   */
  textures?: TextureSource;
}

export interface PreviewServer {
  url: string;
  token: string;
  close(): Promise<void>;
}

interface AddonAccess {
  root: string;
  realScopes: readonly string[];
  prefix: string;
  folders?: ReadonlyMap<string, string>;
}

const FORBIDDEN = "forbidden";

function insideRoot(root: string, path: string): string | null {
  if (path.includes("\0") || path.split(/[\\/]/).includes("..")) return null;
  const target = resolve(root, path);
  const offset = relative(root, target);
  return offset === ".." || offset.startsWith(`..${sep}`) || isAbsolute(offset) ? null : target;
}

function withinScope(access: AddonAccess, real: string): boolean {
  return access.realScopes.some((scope) => isWithin(scope, real));
}

function canonicalFolder(access: AddonAccess, path: string): string {
  const [first = "", ...rest] = path.split("/");
  const folder = access.folders?.get(first.toLowerCase());
  return folder === undefined ? path : [folder, ...rest].join("/");
}

async function listedFile(access: AddonAccess, path: string, entry: Dirent): Promise<string[]> {
  if (entry.isSymbolicLink()) {
    const real = await realpath(path).catch(() => null);
    if (real === null || !withinScope(access, real) || !(await stat(real)).isFile()) return [];
  }
  return [access.prefix + relative(access.root, path).split(sep).join(posix.sep)];
}

async function listFiles(access: AddonAccess, directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((entry) => {
      const path = resolve(directory, entry.name);
      return entry.isDirectory() ? listFiles(access, path) : listedFile(access, path, entry);
    }),
  );
  return nested.flat();
}

function send(response: ServerResponse, status: number, body: string | Buffer, type = "text/plain; charset=utf-8"): void {
  response.writeHead(status, { "content-type": type });
  response.end(body);
}

async function resolveReal(access: AddonAccess, path: string): Promise<string | "forbidden" | "missing"> {
  const target = insideRoot(access.root, canonicalFolder(access, path));
  if (target === null) return "forbidden";
  const real = await realpath(target).catch(() => null);
  if (real === null) return "missing";
  return withinScope(access, real) ? real : "forbidden";
}

async function serveAddonFile(access: AddonAccess, path: string, response: ServerResponse): Promise<void> {
  const real = await resolveReal(access, path);
  if (real === "forbidden") return send(response, 403, FORBIDDEN);
  if (real === "missing") return send(response, 404, "not found");
  try {
    send(response, 200, await readFile(real));
  } catch {
    send(response, 404, "not found");
  }
}

async function serveAddonList(access: AddonAccess, prefix: string, response: ServerResponse): Promise<void> {
  const real = await resolveReal(access, prefix);
  if (real === "forbidden") return send(response, 403, FORBIDDEN);
  if (real === "missing") return send(response, 200, "[]", "application/json");
  try {
    send(response, 200, JSON.stringify(await listFiles(access, resolve(access.root, canonicalFolder(access, prefix)))), "application/json");
  } catch {
    send(response, 200, "[]", "application/json");
  }
}

async function readBundle(access: AddonAccess, paths: readonly string[]): Promise<string> {
  const texts = await Promise.all(paths.map((path) => readFile(resolve(access.root, path.slice(access.prefix.length)), "utf8")));
  return JSON.stringify(Object.fromEntries(paths.map((path, index) => [path, texts[index]])));
}

type ClientCodeAnswer = { readonly json: string } | "forbidden" | "missing";

/**
 * The client's addons as JSON objects from path to text: every TOC directly
 * in an addon folder, or every Lua, XML and TOC file of the named addon
 * folders. The addon folders are listed and each body is built once per
 * server, unless reading them fails. Missing when the client data holds no
 * addons directory, and forbidden when a name is not one of its addon
 * folders.
 */
class ClientCode {
  private readonly root: string;
  private code: Promise<{ access: AddonAccess; folders: ReadonlySet<string> } | null> | null = null;
  private readonly bodies = new Map<string, Promise<string>>();

  constructor(clientData: string) {
    this.root = resolve(clientData, CLIENT_CODE_DIRECTORY);
  }

  async tocs(): Promise<ClientCodeAnswer> {
    const code = await this.load();
    if (code === null) return "missing";
    const json = await this.cached("", async () => {
      const lists = await Promise.all(
        [...code.folders].map(async (folder) => {
          const directory = resolve(code.access.root, folder);
          const entries = await readdir(directory, { withFileTypes: true });
          const tocs = entries.filter((entry) => !entry.isDirectory() && entry.name.toLowerCase().endsWith(".toc"));
          return Promise.all(tocs.map((entry) => listedFile(code.access, resolve(directory, entry.name), entry)));
        }),
      );
      return readBundle(code.access, lists.flat(2));
    });
    return { json };
  }

  async bundle(folders: readonly string[]): Promise<ClientCodeAnswer> {
    const code = await this.load();
    if (code === null) return "missing";
    if (!folders.every((folder) => code.folders.has(folder))) return FORBIDDEN;
    const json = await this.cached([...folders].sort().join(","), async () => {
      const lists = await Promise.all(folders.map((folder) => listFiles(code.access, resolve(code.access.root, folder))));
      return readBundle(code.access, lists.flat().filter((path) => CLIENT_CODE_FILE.test(path)));
    });
    return { json };
  }

  private load(): Promise<{ access: AddonAccess; folders: ReadonlySet<string> } | null> {
    const { root } = this;
    this.code ??= Promise.all([realpath(root), readdir(root, { withFileTypes: true })]).then(
      ([realScope, entries]) => ({
        access: { root, realScopes: [realScope], prefix: `${CLIENT_ADDONS_DIRECTORY}/` },
        folders: new Set(entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name)),
      }),
      (error: unknown) => {
        if (error instanceof Error && "code" in error && error.code === "ENOENT") return null;
        this.code = null;
        throw error;
      },
    );
    return this.code;
  }

  private cached(key: string, build: () => Promise<string>): Promise<string> {
    const existing = this.bodies.get(key);
    if (existing !== undefined) return existing;
    const body = build();
    this.bodies.set(key, body);
    body.catch(() => this.bodies.delete(key));
    return body;
  }
}

async function serveClientCode(answer: Promise<ClientCodeAnswer>, response: ServerResponse): Promise<void> {
  const code = await answer.catch((error: unknown) => new Error(`client code unavailable: ${error instanceof Error ? error.message : String(error)}`));
  if (code instanceof Error) return send(response, 502, code.message);
  if (code === FORBIDDEN) return send(response, 403, FORBIDDEN);
  if (code === "missing") return send(response, 404, "not found");
  send(response, 200, code.json, "application/json");
}

async function serveClientFile(access: AddonAccess, path: string, response: ServerResponse): Promise<void> {
  const real = await resolveReal(access, path);
  if (real === "forbidden") return send(response, 403, FORBIDDEN);
  if (real === "missing") return send(response, 404, "not found");
  try {
    const body = await readFile(real);
    response.writeHead(200, { "content-type": CLIENT_CONTENT_TYPES[extname(real).toLowerCase()] ?? "application/octet-stream" });
    response.end(body);
  } catch {
    send(response, 404, "not found");
  }
}

type TextureAnswer = Uint8Array | "forbidden" | "missing";

/**
 * The client's textures as PNG, cached under `textures/` in the client data
 * at the game path without its extension. A cached file is served without
 * reading the texture index; a miss is looked up in the index, which is read
 * once per server, decoded by the source once however many requests ask for
 * it at the same time, and written into the cache under a temporary name
 * renamed into place. Paths that would read or write outside the client data
 * are forbidden.
 */
class ClientTextures {
  private readonly clientData: string;
  private readonly source: TextureSource | undefined;
  private readonly root: string;
  private readonly realScope: Promise<string>;
  private index: Promise<{ byPath: ReadonlyMap<string, number>; byId: ReadonlyMap<number, string> }> | null = null;
  private readonly pending = new Map<string, Promise<TextureAnswer>>();

  constructor(clientData: string, source: TextureSource | undefined) {
    this.clientData = clientData;
    this.source = source;
    this.root = resolve(clientData, TEXTURES_DIRECTORY);
    this.realScope = realpath(clientData);
  }

  async byPath(spelled: string): Promise<TextureAnswer> {
    const key = textureKey(spelled);
    if (key === null) return FORBIDDEN;
    const cached = await this.cached(key);
    if (cached !== "missing") return cached;
    const id = (await this.loadIndex()).byPath.get(`${key}.blp`);
    return id === undefined ? "missing" : this.decode(key, id);
  }

  async byId(id: number): Promise<TextureAnswer> {
    const path = (await this.loadIndex()).byId.get(id);
    if (path === undefined) return "missing";
    const key = textureKey(path);
    if (key === null) return FORBIDDEN;
    const cached = await this.cached(key);
    return cached === "missing" ? this.decode(key, id) : cached;
  }

  close(): Promise<void> {
    return this.source?.close() ?? Promise.resolve();
  }

  private loadIndex() {
    this.index ??= readFile(join(this.clientData, TEXTURE_INDEX_FILE), "utf8").then((text) => {
      const entries = Object.entries(TextureIndexSchema.parse(JSON.parse(text)));
      return { byPath: new Map(entries), byId: new Map(entries.map(([path, id]) => [id, path])) };
    });
    return this.index;
  }

  private file(key: string): string {
    return join(this.root, `${key}.png`);
  }

  private async cached(key: string): Promise<TextureAnswer> {
    const real = await realpath(this.file(key)).catch(() => null);
    if (real === null) return "missing";
    if (!isWithin(await this.realScope, real)) return FORBIDDEN;
    return readFile(real);
  }

  private decode(key: string, id: number): Promise<TextureAnswer> {
    const { source } = this;
    if (source === undefined) return Promise.resolve("missing");
    const running = this.pending.get(key);
    if (running !== undefined) return running;
    const work = this.write(key, id, source).finally(() => this.pending.delete(key));
    this.pending.set(key, work);
    return work;
  }

  private async write(key: string, id: number, source: TextureSource): Promise<TextureAnswer> {
    const file = this.file(key);
    let existing = dirname(file);
    while (!(await access(existing).then(() => true, () => false))) existing = dirname(existing);
    if (!isWithin(await this.realScope, await realpath(existing))) return FORBIDDEN;
    const png = await source.png(id);
    await mkdir(dirname(file), { recursive: true });
    const partial = `${file}.${process.pid}-${randomBytes(6).toString("hex")}.partial`;
    await writeFile(partial, png, { flag: "wx" });
    await rename(partial, file).catch(async (error: unknown) => {
      await rm(partial, { force: true });
      throw error;
    });
    return png;
  }
}

/** The lower-case game path of a texture name without its extension, or null when it could leave the textures directory. */
function textureKey(spelled: string): string | null {
  const path = spelled.replaceAll("\\", "/").toLowerCase();
  return path === "" || UNSAFE_GAME_PATH.test(path) ? null : path.replace(EXTENSION, "");
}

async function serveClientTexture(answer: Promise<TextureAnswer>, response: ServerResponse): Promise<void> {
  const png = await answer.catch((error: unknown) => new Error(`texture unavailable: ${error instanceof Error ? error.message : String(error)}`));
  if (png instanceof Error) return send(response, 502, png.message);
  if (png === FORBIDDEN) return send(response, 403, FORBIDDEN);
  if (png === "missing") return send(response, 404, "not found");
  send(response, 200, Buffer.from(png.buffer, png.byteOffset, png.byteLength), "image/png");
}

function matchesToken(given: string, token: string): boolean {
  const left = Buffer.from(given);
  const right = Buffer.from(token);
  return left.length === right.length && timingSafeEqual(left, right);
}

function decodePath(encoded: string): string | null {
  try {
    return decodeURIComponent(encoded);
  } catch {
    return null;
  }
}

/**
 * Serves the preview page through Vite in middleware mode, plus read-only
 * `/addons/<path>` and `/addons-list?prefix=` routes over `addonsRoot`.
 * Paths under `__fakes__/` on those routes come from the fakes the tool
 * ships. `/client/<path>?token=` serves files from `clientData`, and
 * `/client-tocs` and `/client-bundle?addons=<folder>,<folder>` serve the
 * client's own addons from it in one response each (see {@link ClientCode}),
 * under the `__client__/` prefix. `/client-texture?path=<game path>` and
 * `/client-texture?id=<file data ID>` serve a client texture as PNG (see
 * {@link ClientTextures}).
 * Vite transpiles the workspace's TypeScript and resolves the wasm asset
 * on demand, so no build step has to run before a preview. It binds to
 * 127.0.0.1, refuses other Host headers, and requires the returned `token`
 * in the `x-preview-token` header on the addon, client code and client
 * texture routes and in the query string on the client route.
 */
export async function startPreviewServer(options: PreviewServerOptions): Promise<PreviewServer> {
  const root = resolve(options.addonsRoot);
  const scoped = options.scope === undefined ? null : [options.scope, ...(await dependencyFolders(root, options.scope))];
  const access: AddonAccess = {
    root,
    realScopes: await Promise.all((scoped ?? [""]).map((folder) => realpath(join(root, folder)))),
    prefix: "",
    ...(scoped === null ? {} : { folders: new Map(scoped.map((folder) => [folder.toLowerCase(), folder])) }),
  };
  const fakes: AddonAccess = { root: FAKES_ROOT, realScopes: [await realpath(FAKES_ROOT)], prefix: `${SHIPPED_FAKES_DIRECTORY}/` };
  const client: AddonAccess | null =
    options.clientData === undefined ? null : { root: resolve(options.clientData), realScopes: [await realpath(options.clientData)], prefix: "" };
  const clientCode = options.clientData === undefined ? null : new ClientCode(options.clientData);
  const clientTextures = options.clientData === undefined ? null : new ClientTextures(options.clientData, options.textures);
  const route = (path: string): [AddonAccess, string] =>
    path === SHIPPED_FAKES_DIRECTORY || path.startsWith(fakes.prefix) ? [fakes, path.slice(fakes.prefix.length)] : [access, path];
  const token = randomBytes(32).toString("hex");
  const hosts = new Set<string>();
  const entry = options.entry === undefined ? DEFAULT_ENTRY : `/@fs${options.entry}`;
  const vite: ViteDevServer = await createViteServer({
    root: RENDERER_ROOT,
    appType: "custom",
    logLevel: "warn",
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null, cors: false, fs: { allow: [join(WORKSPACE_ROOT, "packages"), join(WORKSPACE_ROOT, "node_modules")] } },
    optimizeDeps: { noDiscovery: true, include: ["wasmoon-lua5.1"] },
  });
  const handle = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    if (!hosts.has(request.headers.host ?? "")) return send(response, 403, FORBIDDEN);
    const rawTarget = request.url ?? "/";
    const split = rawTarget.search(/[?#]/);
    const rawPath = split === -1 ? rawTarget : rawTarget.slice(0, split);
    const url = new URL(rawTarget, "http://localhost");
    if (rawPath.startsWith("/client/")) {
      const path = decodePath(rawPath.slice("/client/".length));
      if (path === null || !matchesToken(url.searchParams.get("token") ?? "", token)) return send(response, 403, FORBIDDEN);
      if (client === null) return send(response, 404, "not found");
      return serveClientFile(client, path, response);
    }
    if (rawPath === "/client-tocs" || rawPath === "/client-bundle") {
      if (!matchesToken(String(request.headers["x-preview-token"] ?? ""), token)) return send(response, 403, FORBIDDEN);
      if (clientCode === null) return send(response, 404, "not found");
      const folders = (url.searchParams.get("addons") ?? "").split(",");
      return serveClientCode(rawPath === "/client-tocs" ? clientCode.tocs() : clientCode.bundle(folders), response);
    }
    if (rawPath === "/client-texture") {
      if (!matchesToken(String(request.headers["x-preview-token"] ?? ""), token)) return send(response, 403, FORBIDDEN);
      if (clientTextures === null) return send(response, 404, "not found");
      const [path, id] = [url.searchParams.get("path"), url.searchParams.get("id")];
      if (path !== null) return serveClientTexture(clientTextures.byPath(path), response);
      if (id !== null && FILE_DATA_ID.test(id)) return serveClientTexture(clientTextures.byId(Number(id)), response);
      return send(response, 403, FORBIDDEN);
    }
    const isFile = rawPath.startsWith("/addons/");
    if (isFile || rawPath === "/addons-list") {
      if (!matchesToken(String(request.headers["x-preview-token"] ?? ""), token)) return send(response, 403, FORBIDDEN);
      const path = isFile ? decodePath(rawPath.slice("/addons/".length)) : (url.searchParams.get("prefix") ?? "");
      if (path === null) return send(response, 403, FORBIDDEN);
      const [target, targetPath] = route(path);
      return isFile ? serveAddonFile(target, targetPath, response) : serveAddonList(target, targetPath, response);
    }
    if (url.pathname === "/") {
      const html = (await readFile(resolve(RENDERER_ROOT, "index.html"), "utf8")).replace(DEFAULT_ENTRY, entry);
      return send(response, 200, await vite.transformIndexHtml("/", html), "text/html; charset=utf-8");
    }
    vite.middlewares(request, response, () => send(response, 404, "not found"));
  };
  const server: Server = createHttpServer((request, response) => {
    handle(request, response).catch((error: unknown) => send(response, 500, String(error)));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;
  hosts.add(`127.0.0.1:${port}`).add(`localhost:${port}`);
  return {
    url: `http://127.0.0.1:${port}`,
    token,
    async close() {
      await (clientTextures?.close() ?? options.textures?.close());
      await vite.close();
      server.closeAllConnections();
      await new Promise<void>((done) => server.close(() => done()));
    },
  };
}
