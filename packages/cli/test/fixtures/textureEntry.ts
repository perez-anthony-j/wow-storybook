import type { FrameNode, FrameSnapshot } from "@wow-storybook/contracts";
import { paintSnapshot } from "@wow-storybook/renderer";

const SCREEN = { width: 64, height: 80 };
const ROW = 10;

function region(index: number, overrides: Partial<FrameNode>): FrameNode {
  return {
    id: index + 1,
    name: null,
    objectType: "Texture",
    parentId: null,
    rect: { left: 0, bottom: SCREEN.height - Math.floor(index / 2) * ROW - 4, width: 32, height: 4 },
    anchors: [],
    shown: true,
    visible: true,
    alpha: 1,
    effectiveScale: 1,
    strata: null,
    level: null,
    drawLayer: "ARTWORK",
    subLevel: null,
    clipsChildren: false,
    mouseEnabled: false,
    text: null,
    textColor: null,
    font: null,
    fontHeight: null,
    fontFlags: null,
    stringWidth: null,
    stringHeight: null,
    justifyH: null,
    justifyV: null,
    texture: "halves",
    atlas: null,
    colorTexture: null,
    texCoords: [0, 0, 0, 1, 1, 0, 1, 1],
    vertexColor: null,
    line: null,
    ...overrides,
  };
}

const rows: Partial<FrameNode>[] = [
  {},
  { horizTile: true },
  { texCoords: [0, 0, 0, 1, 2, 0, 2, 1], horizWrap: "REPEAT" },
  { rotation: Math.PI },
  { blendMode: "ADD" },
  { desaturation: 1 },
  { vertexColor: { r: 0.5, g: 0.5, b: 0.5, a: 1 } },
];

const nodes = rows.flatMap((overrides, row) => [
  region(row * 2, { texture: null, colorTexture: row === 4 ? { r: 0.5, g: 0, b: 0, a: 1 } : { r: 0, g: 0, b: 0, a: 0 }, drawLayer: "BACKGROUND" }),
  region(row * 2 + 1, overrides),
]);
const snapshot: FrameSnapshot = { screen: SCREEN, nodes };

const pixels = new Uint8ClampedArray(8 * 4 * 4);
for (let pixel = 0; pixel < 32; pixel += 1) pixels.set(pixel % 8 < 4 ? [255, 0, 0, 255] : [0, 0, 255, 255], pixel * 4);
const halves = await createImageBitmap(new ImageData(pixels, 8, 4));

const container = document.getElementById("preview-root");
if (container === null) throw new Error("missing #preview-root");
paintSnapshot(snapshot, container, { resolveTexture: (name) => (name === "halves" ? halves : null) });
document.body.dataset["painted"] = "true";
