import { randomBytes, timingSafeEqual } from "node:crypto";
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { createServer as createHttpServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { isAbsolute, join, posix, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer as createViteServer } from "vite";
import type { ViteDevServer } from "vite";

const RENDERER_ROOT = fileURLToPath(new URL("../../renderer", import.meta.url));
const WORKSPACE_ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const DEFAULT_ENTRY = "/src/entry.ts";

export interface PreviewServerOptions {
  addonsRoot: string;
  /** Absolute path of the module the page loads instead of the renderer's own entry. */
  entry?: string;
  /** Name of the one folder under `addonsRoot` that is reachable; every other path is refused. */
  scope?: string;
}

export interface PreviewServer {
  url: string;
  token: string;
  close(): Promise<void>;
}

interface AddonAccess {
  root: string;
  realScope: string;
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
      return [relative(access.root, path).split(sep).join(posix.sep)];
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

function hasToken(request: IncomingMessage, token: string): boolean {
  const given = Buffer.from(String(request.headers["x-preview-token"] ?? ""));
  const expected = Buffer.from(token);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Serves the preview page through Vite in middleware mode, plus read-only
 * `/addons/<path>` and `/addons-list?prefix=` routes over `addonsRoot`.
 * Vite transpiles the workspace's TypeScript and resolves the wasm asset
 * on demand, so no build step has to run before a preview. It binds to
 * 127.0.0.1, refuses other Host headers, and requires the returned `token`
 * in the `x-preview-token` header on the addon routes.
 */
export async function startPreviewServer(options: PreviewServerOptions): Promise<PreviewServer> {
  const root = resolve(options.addonsRoot);
  const access: AddonAccess = {
    root,
    realScope: await realpath(options.scope === undefined ? root : join(root, options.scope)),
  };
  const token = randomBytes(32).toString("hex");
  const hosts = new Set<string>();
  const entry = options.entry === undefined ? DEFAULT_ENTRY : `/@fs${options.entry}`;
  const vite: ViteDevServer = await createViteServer({
    root: RENDERER_ROOT,
    appType: "custom",
    logLevel: "warn",
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null, fs: { allow: [WORKSPACE_ROOT] } },
    optimizeDeps: { noDiscovery: true, include: ["wasmoon-lua5.1"] },
  });
  const handle = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    if (!hosts.has(request.headers.host ?? "")) return send(response, 403, FORBIDDEN);
    const rawTarget = request.url ?? "/";
    const split = rawTarget.search(/[?#]/);
    const rawPath = split === -1 ? rawTarget : rawTarget.slice(0, split);
    const isFile = rawPath.startsWith("/addons/");
    if (isFile || rawPath === "/addons-list") {
      if (!hasToken(request, token)) return send(response, 403, FORBIDDEN);
      if (isFile) {
        const encoded = rawPath.slice("/addons/".length);
        const path = (() => {
          try {
            return decodeURIComponent(encoded);
          } catch {
            return null;
          }
        })();
        return path === null ? send(response, 403, FORBIDDEN) : serveAddonFile(access, path, response);
      }
      const prefix = new URL(rawTarget, "http://localhost").searchParams.get("prefix") ?? "";
      return serveAddonList(access, prefix, response);
    }
    const url = new URL(rawTarget, "http://localhost");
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
