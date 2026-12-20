import type { Color, FrameNode, FrameSnapshot } from "@wow-storybook/contracts";
import { parseColorEscapes } from "./colorEscapes.ts";
import { defaultFontFamilyFor } from "./fonts.ts";
import type { FontSpec } from "@wow-storybook/engine";
import { paintOrder, toCssBox } from "./order.ts";
import type { CssBox } from "./order.ts";

export interface PaintOptions {
  /** Returns a URL for a texture path or atlas name, or null when none is available. */
  resolveTexture?: (name: string) => string | null;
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

function paintTexture(element: HTMLElement, node: FrameNode, options: PaintOptions): void {
  const name = node.texture ?? node.atlas;
  if (node.colorTexture !== null) {
    element.style.background = css(multiply(node.colorTexture, node.vertexColor));
    return;
  }
  if (name === null) return;
  const url = options.resolveTexture?.(name) ?? null;
  if (url === null) {
    element.style.background = "rgba(128, 128, 128, 0.35)";
    element.style.border = "1px dashed rgba(200, 200, 200, 0.6)";
    element.style.font = "9px sans-serif";
    element.style.color = "rgba(255, 255, 255, 0.8)";
    element.style.overflow = "hidden";
    element.textContent = name;
    return;
  }
  element.style.backgroundImage = `url(${JSON.stringify(url)})`;
  element.style.backgroundRepeat = "no-repeat";
  if (node.vertexColor !== null) {
    element.style.backgroundColor = css(node.vertexColor);
    element.style.backgroundBlendMode = "multiply";
  }
  if (node.texCoords === null) {
    element.style.backgroundSize = "100% 100%";
    return;
  }
  const xs = [0, 2, 4, 6].map((i) => node.texCoords?.[i] ?? 0);
  const ys = [1, 3, 5, 7].map((i) => node.texCoords?.[i] ?? 0);
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const spanX = right - left;
  const spanY = bottom - top;
  element.style.backgroundSize = `${100 / spanX}% ${100 / spanY}%`;
  const positionX = spanX >= 1 ? 0 : (left / (1 - spanX)) * 100;
  const positionY = spanY >= 1 ? 0 : (top / (1 - spanY)) * 100;
  element.style.backgroundPosition = `${positionX}% ${positionY}%`;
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
  else paintTexture(element, node, options);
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
