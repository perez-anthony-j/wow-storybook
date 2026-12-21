import { randomBytes, timingSafeEqual } from "node:crypto";
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { createServer as createHttpServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, isAbsolute, join, posix, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer as createViteServer } from "vite";
import type { ViteDevServer } from "vite";
import { SHIPPED_FAKES_DIRECTORY } from "@wow-storybook/contracts";

const RENDERER_ROOT = fileURLToPath(new URL("../../renderer", import.meta.url));
const WORKSPACE_ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const FAKES_ROOT = fileURLToPath(new URL("../../engine/fakes", import.meta.url));
const CLIENT_CONTENT_TYPES: Record<string, string> = { ".ttf": "font/ttf", ".png": "image/png" };
const DEFAULT_ENTRY = "/src/entry.ts";

export interface PreviewServerOptions {
  addonsRoot: string;
  /** Absolute path of the module the page loads instead of the renderer's own entry. */
  entry?: string;
  /** Name of the one folder under `addonsRoot` that is reachable; every other path is refused. */
  scope?: string;
  /** Extracted client data for one build; served read-only under `/client/`. */
  clientData?: string;
}

export interface PreviewServer {
  url: string;
  token: string;
  close(): Promise<void>;
}

interface AddonAccess {
  root: string;
  realScope: string;
  prefix: string;
}

const FORBIDDEN = "forbidden";

function insideRoot(root: string, path: string): string | null {
  if (path.includes("\0") || path.split(/[\\/]/).includes("..")) return null;
  const target = resolve(root, path);
  const offset = relative(root, target);
  return offset === ".." || offset.startsWith(`..${sep}`) || isAbsolute(offset) ? null : target;
}

function isWithin(directory: string, target: string): boolean {
  const offset = relative(directory, target);
  return offset === "" || !(offset === ".." || offset.startsWith(`..${sep}`) || isAbsolute(offset));
}

async function listFiles(access: AddonAccess, directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const path = resolve(directory, entry.name);
      if (entry.isDirectory()) return listFiles(access, path);
      if (entry.isSymbolicLink()) {
        const real = await realpath(path).catch(() => null);
        if (real === null || !isWithin(access.realScope, real) || !(await stat(real)).isFile()) return [];
      }
      return [access.prefix + relative(access.root, path).split(sep).join(posix.sep)];
    }),
  );
  return nested.flat();
}

function send(response: ServerResponse, status: number, body: string, type = "text/plain; charset=utf-8"): void {
  response.writeHead(status, { "content-type": type });
  response.end(body);
}

async function resolveReal(access: AddonAccess, path: string): Promise<string | "forbidden" | "missing"> {
  const target = insideRoot(access.root, path);
  if (target === null) return "forbidden";
  const real = await realpath(target).catch(() => null);
  if (real === null) return "missing";
  return isWithin(access.realScope, real) ? real : "forbidden";
}

async function serveAddonFile(access: AddonAccess, path: string, response: ServerResponse): Promise<void> {
  const real = await resolveReal(access, path);
  if (real === "forbidden") return send(response, 403, FORBIDDEN);
  if (real === "missing") return send(response, 404, "not found");
  try {
    send(response, 200, await readFile(real, "utf8"));
  } catch {
    send(response, 404, "not found");
  }
}

async function serveAddonList(access: AddonAccess, prefix: string, response: ServerResponse): Promise<void> {
  const real = await resolveReal(access, prefix);
  if (real === "forbidden") return send(response, 403, FORBIDDEN);
  if (real === "missing") return send(response, 200, "[]", "application/json");
  try {
    send(response, 200, JSON.stringify(await listFiles(access, resolve(access.root, prefix))), "application/json");
  } catch {
    send(response, 200, "[]", "application/json");
  }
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
 * ships. `/client/<path>?token=` serves files from `clientData`.
 * Vite transpiles the workspace's TypeScript and resolves the wasm asset
 * on demand, so no build step has to run before a preview. It binds to
 * 127.0.0.1, refuses other Host headers, and requires the returned `token`
 * in the `x-preview-token` header on the addon routes and in the query
 * string on the client route.
 */
export async function startPreviewServer(options: PreviewServerOptions): Promise<PreviewServer> {
  const root = resolve(options.addonsRoot);
  const access: AddonAccess = {
    root,
    realScope: await realpath(options.scope === undefined ? root : join(root, options.scope)),
    prefix: "",
  };
  const fakes: AddonAccess = { root: FAKES_ROOT, realScope: await realpath(FAKES_ROOT), prefix: `${SHIPPED_FAKES_DIRECTORY}/` };
  const client: AddonAccess | null =
    options.clientData === undefined ? null : { root: resolve(options.clientData), realScope: await realpath(options.clientData), prefix: "" };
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
      if (client === null || path === null || !matchesToken(url.searchParams.get("token") ?? "", token)) return send(response, 403, FORBIDDEN);
      return serveClientFile(client, path, response);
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
      await vite.close();
      server.closeAllConnections();
      await new Promise<void>((done) => server.close(() => done()));
    },
  };
}
