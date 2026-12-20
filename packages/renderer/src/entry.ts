import wasmUrl from "wasmoon-lua5.1/dist/liblua5.1.wasm?url";
import { createLuaRuntime, runPreview } from "@wow-storybook/engine";
import { startPreviewPage } from "./page.ts";

const container = document.getElementById("preview-root");
if (container === null) throw new Error("missing #preview-root");
await startPreviewPage({ runPreview, createLua: () => createLuaRuntime(wasmUrl) }, container);
