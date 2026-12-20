import { readdir, readFile } from "node:fs/promises";
import { createServer as createHttpServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { posix, relative, resolve, sep } from "node:path";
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
}

export interface PreviewServer {
  url: string;
  close(): Promise<void>;
}

function insideRoot(root: string, path: string): string | null {
  const target = resolve(root, path);
  const offset = relative(root, target);
  return offset === ".." || offset.startsWith(`..${sep}`) ? null : target;
}

async function listFiles(root: string, directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const path = resolve(directory, entry.name);
      return entry.isDirectory() ? listFiles(root, path) : [relative(root, path).split(sep).join(posix.sep)];
    }),
  );
  return nested.flat();
}

function send(response: ServerResponse, status: number, body: string, type = "text/plain; charset=utf-8"): void {
  response.writeHead(status, { "content-type": type });
  response.end(body);
}

async function serveAddonFile(root: string, path: string, response: ServerResponse): Promise<void> {
  const target = insideRoot(root, path);
  if (target === null) return send(response, 403, "forbidden");
  try {
    send(response, 200, await readFile(target, "utf8"));
  } catch {
    send(response, 404, "not found");
  }
}

async function serveAddonList(root: string, prefix: string, response: ServerResponse): Promise<void> {
  const directory = insideRoot(root, prefix);
  if (directory === null) return send(response, 403, "forbidden");
  try {
    send(response, 200, JSON.stringify(await listFiles(root, directory)), "application/json");
  } catch {
    send(response, 200, "[]", "application/json");
  }
}

/**
 * Serves the preview page through Vite in middleware mode, plus read-only
 * `/addons/<path>` and `/addons-list?prefix=` routes over `addonsRoot`.
 * Vite transpiles the workspace's TypeScript and resolves the wasm asset
 * on demand, so no build step has to run before a preview.
 */
export async function startPreviewServer(options: PreviewServerOptions): Promise<PreviewServer> {
  const root = resolve(options.addonsRoot);
  const entry = options.entry === undefined ? DEFAULT_ENTRY : `/@fs${options.entry}`;
  const vite: ViteDevServer = await createViteServer({
    root: RENDERER_ROOT,
    appType: "custom",
    logLevel: "warn",
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null, fs: { allow: [WORKSPACE_ROOT] } },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  const handle = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    const url = new URL(request.url ?? "/", "http://localhost");
    if (url.pathname.startsWith("/addons/")) {
      return serveAddonFile(root, decodeURIComponent(url.pathname.slice("/addons/".length)), response);
    }
    if (url.pathname === "/addons-list") return serveAddonList(root, url.searchParams.get("prefix") ?? "", response);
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
  return {
    url: `http://127.0.0.1:${port}`,
    async close() {
      await vite.close();
      server.closeAllConnections();
      await new Promise<void>((done) => server.close(() => done()));
    },
  };
}
