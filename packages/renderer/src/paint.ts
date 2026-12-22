import type { Color, FrameNode, FrameSnapshot } from "@wow-storybook/contracts";
import { parseColorEscapes } from "./colorEscapes.ts";
import { defaultFontFamilyFor } from "./fonts.ts";
import type { FontSpec } from "@wow-storybook/engine";
import { paintOrder, toCssBox } from "./order.ts";
import type { CssBox } from "./order.ts";

export interface PaintOptions {
  /** Returns the decoded image for a node's `texture` value, or null to paint a placeholder. */
  resolveTexture?: (name: string) => ImageBitmap | null;
  fontFamilyFor?: (font: FontSpec) => string;
}

const DEFAULT_FONT_PATH = "Fonts\\FRIZQT__.TTF";

const WHITE: Color = { r: 1, g: 1, b: 1, a: 1 };

const ALIGN_ITEMS = { TOP: "flex-start", MIDDLE: "center", BOTTOM: "flex-end" } as const;

function css(color: Color): string {
  const channel = (value: number): number => Math.round(value * 255);
  return `rgba(${channel(color.r)}, ${channel(color.g)}, ${channel(color.b)}, ${color.a})`;
}

function multiply(a: Color, b: Color | null): Color {
  if (b === null) return a;
  return { r: a.r * b.r, g: a.g * b.g, b: a.b * b.b, a: a.a * b.a };
}

function intersect(a: CssBox, b: CssBox): CssBox {
  const left = Math.max(a.left, b.left);
  const top = Math.max(a.top, b.top);
  const right = Math.min(a.left + a.width, b.left + b.width);
  const bottom = Math.min(a.top + a.height, b.top + b.height);
  return { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}

function lineBox(node: FrameNode, screenHeight: number): CssBox | null {
  if (node.line === null) return null;
  const { start, end, thickness } = node.line;
  const left = Math.min(start.x, end.x) - thickness;
  const right = Math.max(start.x, end.x) + thickness;
  const top = screenHeight - Math.max(start.y, end.y) - thickness;
  const bottom = screenHeight - Math.min(start.y, end.y) + thickness;
  return { left, top, width: right - left, height: bottom - top };
}

function nodeBox(node: FrameNode, screenHeight: number): CssBox | null {
  if (node.line !== null) return lineBox(node, screenHeight);
  return node.rect === null ? null : toCssBox(node.rect, screenHeight);
}

function clipBoxFor(node: FrameNode, byId: ReadonlyMap<number, FrameNode>, screenHeight: number): CssBox | null {
  let clip: CssBox | null = null;
  for (let ancestor = byId.get(node.parentId ?? -1); ancestor !== undefined; ancestor = byId.get(ancestor.parentId ?? -1)) {
    if (!ancestor.clipsChildren || ancestor.rect === null) continue;
    const box = toCssBox(ancestor.rect, screenHeight);
    clip = clip === null ? box : intersect(clip, box);
  }
  return clip;
}

function applyClip(element: HTMLElement, box: CssBox, clip: CssBox): void {
  const visible = intersect(box, clip);
  const top = Math.max(0, visible.top - box.top);
  const left = Math.max(0, visible.left - box.left);
  const right = Math.max(0, box.left + box.width - (visible.left + visible.width));
  const bottom = Math.max(0, box.top + box.height - (visible.top + visible.height));
  if (visible.width === 0 || visible.height === 0) element.style.clipPath = "inset(100%)";
  else if (top + left + right + bottom > 0) element.style.clipPath = `inset(${top}px ${right}px ${bottom}px ${left}px)`;
}

function paintLine(element: HTMLElement, node: FrameNode, box: CssBox, screenHeight: number): void {
  if (node.line === null) return;
  const { start, end, thickness } = node.line;
  const startX = start.x - box.left;
  const startY = screenHeight - start.y - box.top;
  const endX = end.x - box.left;
  const endY = screenHeight - end.y - box.top;
  const stroke = document.createElement("div");
  stroke.style.position = "absolute";
  stroke.style.left = `${startX}px`;
  stroke.style.top = `${startY - thickness / 2}px`;
  stroke.style.width = `${Math.hypot(endX - startX, endY - startY)}px`;
  stroke.style.height = `${thickness}px`;
  stroke.style.transformOrigin = "0 50%";
  stroke.style.transform = `rotate(${Math.atan2(endY - startY, endX - startX)}rad)`;
  stroke.style.background = css(multiply(node.colorTexture ?? WHITE, node.vertexColor));
  element.append(stroke);
}

const DEFAULT_TEX_COORDS = [0, 0, 0, 1, 1, 0, 1, 1] as const;

interface Size {
  width: number;
  height: number;
}

export interface TexturePattern {
  /** Maps image pixels to box pixels, in `DOMMatrix` order a, b, c, d, e, f. */
  matrix: [number, number, number, number, number, number];
  repetition: "repeat" | "repeat-x" | "repeat-y" | "no-repeat";
}

function repetitionOf(repeatX: boolean, repeatY: boolean): TexturePattern["repetition"] {
  if (repeatX && repeatY) return "repeat";
  if (repeatX) return "repeat-x";
  if (repeatY) return "repeat-y";
  return "no-repeat";
}

/**
 * How a texture node's image lands in its box: the corners of `texCoords`
 * (upper-left, lower-left, upper-right) give the image point under each
 * box corner, `horizTile` and `vertTile` repeat the image at its own pixel
 * size along an axis, and a `REPEAT` wrap mode repeats coordinates past 0
 * to 1. Null when the coordinates or the box do not span an area.
 */
export function texturePattern(node: FrameNode, box: Size, image: Size): TexturePattern | null {
  const [ulx, uly, llx, lly, urx, ury] = node.texCoords ?? DEFAULT_TEX_COORDS;
  const scaleX = node.horizTile === true ? box.width : image.width;
  const scaleY = node.vertTile === true ? box.height : image.height;
  const a = (scaleX * (urx - ulx)) / box.width;
  const c = (scaleX * (llx - ulx)) / box.height;
  const b = (scaleY * (ury - uly)) / box.width;
  const d = (scaleY * (lly - uly)) / box.height;
  const e = scaleX * ulx;
  const f = scaleY * uly;
  const determinant = a * d - b * c;
  if (determinant === 0 || !Number.isFinite(determinant)) return null;
  const repeatX = node.horizTile === true || node.horizWrap === "REPEAT";
  const repeatY = node.vertTile === true || node.vertWrap === "REPEAT";
  return {
    matrix: [d / determinant, -b / determinant, -c / determinant, a / determinant, (c * f - d * e) / determinant, (b * e - a * f) / determinant],
    repetition: repetitionOf(repeatX, repeatY),
  };
}

export interface TextureCompositing {
  opacity: number;
  mixBlendMode: "plus-lighter" | "multiply" | null;
  transform: string | null;
  filter: string | null;
}

/** The CSS a texture node's blend mode, vertex alpha, rotation and desaturation call for. */
export function textureCompositing(node: FrameNode): TextureCompositing {
  return {
    opacity: node.alpha * (node.vertexColor?.a ?? 1),
    mixBlendMode: node.blendMode === "ADD" ? "plus-lighter" : node.blendMode === "MOD" ? "multiply" : null,
    transform: node.rotation === undefined || node.rotation === 0 ? null : `rotate(${-node.rotation}rad)`,
    filter: node.desaturation === undefined || node.desaturation === 0 ? null : `grayscale(${node.desaturation})`,
  };
}

function paintPlaceholder(element: HTMLElement, name: string): void {
  element.style.background = "rgba(128, 128, 128, 0.35)";
  element.style.border = "1px dashed rgba(200, 200, 200, 0.6)";
  element.style.font = "9px sans-serif";
  element.style.color = "rgba(255, 255, 255, 0.8)";
  element.style.overflow = "hidden";
  element.textContent = name;
}

interface TextureCanvas {
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D;
  scale: DOMMatrix;
}

function createTextureCanvas(box: Size): TextureCanvas {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.ceil(box.width));
  canvas.height = Math.max(1, Math.ceil(box.height));
  canvas.style.display = "block";
  canvas.style.width = "100%";
  canvas.style.height = "100%";
  const context = canvas.getContext("2d");
  if (context === null) throw new Error("2d canvas context unavailable");
  return { canvas, context, scale: new DOMMatrix([canvas.width / box.width, 0, 0, canvas.height / box.height, 0, 0]) };
}

function drawTexture({ context, scale }: TextureCanvas, image: ImageBitmap, box: Size, placement: DOMMatrix, fill: CanvasPattern | null): void {
  if (fill === null) {
    context.setTransform(scale.multiply(placement));
    context.drawImage(image, 0, 0);
    return;
  }
  context.setTransform(scale);
  context.fillStyle = fill;
  context.fillRect(0, 0, box.width, box.height);
}

function applyVertexTint({ context, scale }: TextureCanvas, box: Size, tint: Color, redraw: () => void): void {
  context.filter = "none";
  context.globalCompositeOperation = "multiply";
  context.setTransform(scale);
  context.fillStyle = css({ ...tint, a: 1 });
  context.fillRect(0, 0, box.width, box.height);
  context.globalCompositeOperation = "destination-in";
  redraw();
}

function paintTexture(element: HTMLElement, node: FrameNode, box: CssBox, options: PaintOptions): void {
  if (node.colorTexture !== null) {
    element.style.background = css(multiply(node.colorTexture, node.vertexColor));
    return;
  }
  const image = node.texture === null ? null : (options.resolveTexture?.(node.texture) ?? null);
  if (image === null) {
    const name = node.texture ?? node.atlas;
    if (name !== null) paintPlaceholder(element, name);
    return;
  }
  const pattern = texturePattern(node, box, image);
  if (pattern === null) return;
  const target = createTextureCanvas(box);
  const placement = new DOMMatrix(pattern.matrix);
  const fill = pattern.repetition === "no-repeat" ? null : target.context.createPattern(image, pattern.repetition);
  fill?.setTransform(placement);
  const compositing = textureCompositing(node);
  if (compositing.filter !== null) target.context.filter = compositing.filter;
  const draw = (): void => drawTexture(target, image, box, placement, fill);
  draw();
  const tint = node.vertexColor;
  if (tint !== null && (tint.r < 1 || tint.g < 1 || tint.b < 1)) applyVertexTint(target, box, tint, draw);
  element.style.opacity = compositing.opacity === 1 ? "" : String(compositing.opacity);
  if (compositing.mixBlendMode !== null) element.style.mixBlendMode = compositing.mixBlendMode;
  if (compositing.transform !== null) element.style.transform = compositing.transform;
  element.append(target.canvas);
}

export interface TextStyle {
  fontFamily: string;
  stroke: string | null;
}

/** The CSS font family and text stroke a FontString node asks for through its font path and flags. */
export function textStyleFor(node: FrameNode, fontFamilyFor: (font: FontSpec) => string = defaultFontFamilyFor): TextStyle {
  const flags = node.fontFlags ?? "";
  const fontFamily = fontFamilyFor({ path: node.font ?? DEFAULT_FONT_PATH, height: node.fontHeight ?? 12, flags });
  if (flags.includes("THICKOUTLINE")) return { fontFamily, stroke: "2px black" };
  if (flags.includes("OUTLINE")) return { fontFamily, stroke: "1px black" };
  return { fontFamily, stroke: null };
}

function paintText(element: HTMLElement, node: FrameNode, text: string, options: PaintOptions): void {
  const { fontFamily, stroke } = textStyleFor(node, options.fontFamilyFor);
  const height = node.fontHeight ?? 12;
  element.style.display = "flex";
  element.style.alignItems = ALIGN_ITEMS[node.justifyV ?? "MIDDLE"];
  element.style.fontFamily = fontFamily;
  element.style.fontSize = `${height}px`;
  element.style.lineHeight = `${height}px`;
  element.style.color = css(node.textColor ?? WHITE);
  if (stroke !== null) element.style.setProperty("-webkit-text-stroke", stroke);
  const body = document.createElement("div");
  body.style.width = "100%";
  body.style.whiteSpace = "pre-wrap";
  body.style.overflowWrap = "break-word";
  body.style.textAlign = (node.justifyH ?? "CENTER").toLowerCase();
  for (const segment of parseColorEscapes(text)) {
    const span = document.createElement("span");
    span.textContent = segment.text;
    if (segment.color !== null) span.style.color = segment.color;
    body.append(span);
  }
  element.append(body);
}

function createElement(node: FrameNode, box: CssBox, clip: CssBox | null, screenHeight: number, options: PaintOptions): HTMLElement {
  const element = document.createElement("div");
  element.dataset["nodeId"] = String(node.id);
  element.style.position = "absolute";
  element.style.boxSizing = "border-box";
  element.style.pointerEvents = "none";
  element.style.left = `${box.left}px`;
  element.style.top = `${box.top}px`;
  element.style.width = `${box.width}px`;
  element.style.height = `${box.height}px`;
  if (node.alpha !== 1) element.style.opacity = String(node.alpha);
  if (node.line !== null) paintLine(element, node, box, screenHeight);
  else if (node.text !== null) paintText(element, node, node.text, options);
  else paintTexture(element, node, box, options);
  if (clip !== null) applyClip(element, box, clip);
  return element;
}

/**
 * Paints a snapshot into `container` as absolutely positioned elements, one
 * per visible node, sized to the screen in UI units (1 unit = 1 CSS pixel).
 */
export function paintSnapshot(snapshot: FrameSnapshot, container: HTMLElement, options: PaintOptions = {}): void {
  const { width, height } = snapshot.screen;
  const byId = new Map(snapshot.nodes.map((node) => [node.id, node]));
  container.replaceChildren();
  container.style.position = "relative";
  container.style.width = `${width}px`;
  container.style.height = `${height}px`;
  container.style.overflow = "hidden";
  container.style.background = "#14161a";
  for (const node of paintOrder(snapshot.nodes)) {
    const box = nodeBox(node, height);
    if (!node.visible || box === null) continue;
    container.append(createElement(node, box, clipBoxFor(node, byId, height), height, options));
  }
}
