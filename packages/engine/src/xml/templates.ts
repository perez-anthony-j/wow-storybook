import type {
  AnimationGroupDefinition,
  Dimension,
  FontStringDefinition,
  FrameDefinition,
  ObjectDefinition,
  RegionDefinition,
  ScriptDefinition,
  TextureDefinition,
  WidgetChild,
  XmlProblem,
} from "./definitions.ts";

/** Anything `inherits=` can name, or that `CreateFrame` and `CreateTexture` can take as a template. */
export type TemplateDefinition = FrameDefinition | RegionDefinition | AnimationGroupDefinition;

/** A definition with its templates applied, and what went wrong applying them. */
export interface Resolved<T> {
  readonly definition: T;
  readonly problems: readonly XmlProblem[];
}

type MergedObjectFields = Pick<
  ObjectDefinition,
  "inherits" | "mixins" | "secureMixins" | "extraAttributes" | "size" | "anchors" | "keyValues" | "scripts" | "animations" | "extraChildren"
>;

function mergeSize(base: Dimension | null, own: Dimension | null): Dimension | null {
  if (base === null || own === null) return own ?? base;
  return { x: own.x ?? base.x, y: own.y ?? base.y };
}

function scriptKey(script: ScriptDefinition): string {
  return `${script.handler}:${script.intrinsicOrder ?? ""}`;
}

function mergeScripts(inherited: readonly ScriptDefinition[], own: readonly ScriptDefinition[]): ScriptDefinition[] {
  const byHandler = new Map(inherited.map((script) => [scriptKey(script), script]));
  for (const script of own) {
    const previous = byHandler.get(scriptKey(script))?.actions ?? [];
    const actions =
      script.inherit === "prepend" ? [...previous, ...script.actions] : script.inherit === "append" ? [...script.actions, ...previous] : script.actions;
    byHandler.set(scriptKey(script), { ...script, inherit: null, actions });
  }
  return [...byHandler.values()];
}

/** Handlers of an intrinsic run around the instance's own, before it unless they say `postcall`; `none` makes an ordinary handler. Other definitions' handlers are ordinary. */
function scriptOrders(scripts: readonly ScriptDefinition[], intrinsic: boolean): ScriptDefinition[] {
  return scripts.map((script) => {
    const order = intrinsic ? (script.intrinsicOrder ?? "precall") : null;
    return { ...script, intrinsicOrder: order === "none" ? null : order };
  });
}

function mergeObject(base: ObjectDefinition, own: ObjectDefinition): MergedObjectFields {
  return {
    inherits: [],
    mixins: [...base.mixins, ...own.mixins],
    secureMixins: [...base.secureMixins, ...own.secureMixins],
    extraAttributes: new Map([...base.extraAttributes, ...own.extraAttributes]),
    size: mergeSize(base.size, own.size),
    anchors: [...base.anchors, ...own.anchors],
    keyValues: [...base.keyValues, ...own.keyValues],
    scripts: mergeScripts(base.scripts, own.scripts),
    animations: [...base.animations, ...own.animations],
    extraChildren: [...base.extraChildren, ...own.extraChildren],
  };
}

function mergeAnimationGroup(base: AnimationGroupDefinition, own: AnimationGroupDefinition): AnimationGroupDefinition {
  return {
    ...own,
    inherits: [],
    mixins: [...base.mixins, ...own.mixins],
    properties: { ...base.properties, ...own.properties },
    keyValues: [...base.keyValues, ...own.keyValues],
    scripts: mergeScripts(base.scripts, own.scripts),
    animations: [...base.animations, ...own.animations],
  };
}

function mergeTexture(base: TextureDefinition, own: TextureDefinition): TextureDefinition {
  return {
    ...own,
    ...mergeObject(base, own),
    properties: { ...base.properties, ...own.properties },
    color: own.color ?? base.color,
    texCoords: own.texCoords ?? base.texCoords,
    gradient: own.gradient ?? base.gradient,
    maskedTextures: [...base.maskedTextures, ...own.maskedTextures],
  };
}

function mergeFontString(base: FontStringDefinition, own: FontStringDefinition): FontStringDefinition {
  return {
    ...own,
    ...mergeObject(base, own),
    properties: { ...base.properties, ...own.properties },
    color: own.color ?? base.color,
    shadow: own.shadow ?? base.shadow,
    fontHeight: own.fontHeight ?? base.fontHeight,
    fontObject: own.fontObject ?? base.fontObject,
  };
}

function mergeWidgetChild(base: WidgetChild, own: WidgetChild): WidgetChild {
  if (base.kind === "texture" && own.kind === "texture") return { kind: "texture", definition: mergeTexture(base.definition, own.definition) };
  if (base.kind === "fontString" && own.kind === "fontString") return { kind: "fontString", definition: mergeFontString(base.definition, own.definition) };
  if (base.kind === "frame" && own.kind === "frame") return { kind: "frame", definition: mergeFrame(base.definition, own.definition) };
  return own;
}

function mergeFrame(base: FrameDefinition, own: FrameDefinition): FrameDefinition {
  const widgetChildren = new Map(base.widgetChildren);
  for (const [slot, child] of own.widgetChildren) {
    const inherited = widgetChildren.get(slot);
    widgetChildren.set(slot, inherited === undefined ? child : mergeWidgetChild(inherited, child));
  }
  return {
    ...own,
    ...mergeObject(base, own),
    properties: { ...base.properties, ...own.properties },
    layers: [...base.layers, ...own.layers],
    frames: [...base.frames, ...own.frames],
    frameAttributes: [...base.frameAttributes, ...own.frameAttributes],
    widgetChildren,
  };
}

type Inheriting = ObjectDefinition | AnimationGroupDefinition;

function ownChain(definition: Inheriting): string[] {
  return definition.virtual && definition.name !== null ? [definition.name] : [];
}

function label(definition: Inheriting): string {
  const type = "type" in definition ? definition.type : "AnimationGroup";
  return definition.name === null ? `<${type}>` : `<${type} name="${definition.name}">`;
}

interface Inherited {
  readonly name: string;
  readonly template: TemplateDefinition | null;
  readonly chain: readonly string[];
}

class Resolution {
  readonly problems: XmlProblem[] = [];
  private readonly registry: TemplateRegistry;

  constructor(registry: TemplateRegistry) {
    this.registry = registry;
  }

  frame(definition: FrameDefinition, chain: readonly string[]): FrameDefinition {
    return { ...this.applyFrame(null, definition, chain, new Set()), type: this.widgetType(definition.type, chain) };
  }

  region(definition: RegionDefinition, chain: readonly string[]): RegionDefinition {
    return definition.kind === "texture" ? this.applyTexture(null, definition, chain) : this.applyFontString(null, definition, chain);
  }

  /** `applied` holds the intrinsics already applied to the frame being resolved, each of which is applied once. */
  private applyFrame(target: FrameDefinition | null, definition: FrameDefinition, chain: readonly string[], applied: Set<string>): FrameDefinition {
    let result = target;
    const intrinsic = this.intrinsic(definition.type, chain);
    if (intrinsic !== null && !applied.has(definition.type.toLowerCase())) {
      applied.add(definition.type.toLowerCase());
      result = this.applyFrame(result, intrinsic, [...chain, definition.type], applied);
    }
    for (const { name, template, chain: templateChain } of this.inherited(definition, chain)) {
      if (template === null) this.missing(definition, name);
      else if (template.kind === "frame") result = this.applyFrame(result, template, templateChain, applied);
      else this.mismatch(definition, template, "frame");
    }
    const own: FrameDefinition = {
      ...definition,
      scripts: scriptOrders(definition.scripts, definition.intrinsic),
      animations: this.animationGroups(definition.animations, chain),
      layers: definition.layers.map((layer) => ({ ...layer, regions: layer.regions.map((region) => this.region(region, chain)) })),
      frames: definition.frames.map((frame) => this.frame(frame, chain)),
      widgetChildren: new Map([...definition.widgetChildren].map(([slot, child]) => [slot, this.widgetChild(child, chain)])),
    };
    return result === null ? { ...own, inherits: [], scripts: mergeScripts([], own.scripts) } : mergeFrame(result, own);
  }

  private intrinsic(type: string, chain: readonly string[]): FrameDefinition | null {
    const template = this.registry.get(type);
    if (template?.kind !== "frame" || !template.intrinsic || chain.some((link) => link.toLowerCase() === type.toLowerCase())) return null;
    return template;
  }

  widgetType(type: string, chain: readonly string[]): string {
    const intrinsic = this.intrinsic(type, chain);
    return intrinsic === null ? type : this.widgetType(intrinsic.type, [...chain, type]);
  }

  animationGroup(definition: AnimationGroupDefinition, chain: readonly string[]): AnimationGroupDefinition {
    return this.applyAnimationGroup(null, definition, chain);
  }

  private animationGroups(groups: readonly AnimationGroupDefinition[], chain: readonly string[]): AnimationGroupDefinition[] {
    return groups.map((group) => this.animationGroup(group, chain));
  }

  private applyAnimationGroup(target: AnimationGroupDefinition | null, definition: AnimationGroupDefinition, chain: readonly string[]): AnimationGroupDefinition {
    let result = target;
    for (const { name, template, chain: templateChain } of this.inherited(definition, chain)) {
      if (template === null) this.missing(definition, name);
      else if (template.kind === "animationGroup") result = this.applyAnimationGroup(result, template, templateChain);
      else this.mismatch(definition, template, "animation group");
    }
    const own = { ...definition, scripts: scriptOrders(definition.scripts, false) };
    return result === null ? { ...own, inherits: [], scripts: mergeScripts([], own.scripts) } : mergeAnimationGroup(result, own);
  }

  private applyTexture(target: TextureDefinition | null, definition: TextureDefinition, chain: readonly string[]): TextureDefinition {
    let result = target;
    for (const { name, template, chain: templateChain } of this.inherited(definition, chain)) {
      if (template === null) this.missing(definition, name);
      else if (template.kind === "texture") result = this.applyTexture(result, template, templateChain);
      else this.mismatch(definition, template, "texture");
    }
    const own = { ...definition, scripts: scriptOrders(definition.scripts, false), animations: this.animationGroups(definition.animations, chain) };
    return result === null ? { ...own, inherits: [], scripts: mergeScripts([], own.scripts) } : mergeTexture(result, own);
  }

  private applyFontString(target: FontStringDefinition | null, definition: FontStringDefinition, chain: readonly string[]): FontStringDefinition {
    let result = target;
    let fontObject = definition.fontObject;
    for (const { name, template, chain: templateChain } of this.inherited(definition, chain)) {
      if (template === null) fontObject = name;
      else if (template.kind === "fontString") result = this.applyFontString(result, template, templateChain);
      else this.mismatch(definition, template, "font string");
    }
    const own = { ...definition, fontObject, scripts: scriptOrders(definition.scripts, false), animations: this.animationGroups(definition.animations, chain) };
    return result === null ? { ...own, inherits: [], scripts: mergeScripts([], own.scripts) } : mergeFontString(result, own);
  }

  private widgetChild(child: WidgetChild, chain: readonly string[]): WidgetChild {
    switch (child.kind) {
      case "texture":
        return { kind: "texture", definition: this.applyTexture(null, child.definition, chain) };
      case "fontString":
        return { kind: "fontString", definition: this.applyFontString(null, child.definition, chain) };
      case "frame":
        return { kind: "frame", definition: this.frame(child.definition, chain) };
      default:
        return child;
    }
  }

  private inherited(definition: Inheriting, chain: readonly string[]): Inherited[] {
    return definition.inherits.flatMap((name): Inherited[] => {
      if (chain.some((link) => link.toLowerCase() === name.toLowerCase())) {
        this.problem(definition, `Inheritance cycle ${[...chain, name].join(" -> ")} for ${label(definition)}`);
        return [];
      }
      return [{ name, template: this.registry.get(name), chain: [...chain, name] }];
    });
  }

  private missing(definition: Inheriting, name: string): void {
    this.problem(definition, `Couldn't find inherited node "${name}" for ${label(definition)}`);
  }

  private mismatch(definition: Inheriting, template: TemplateDefinition, expected: string): void {
    const actual = template.kind === "animationGroup" ? "AnimationGroup" : template.type;
    this.problem(definition, `${label(definition)} inherits "${template.name ?? ""}", which is a <${actual}>, not a ${expected} template`);
  }

  private problem(definition: Inheriting, message: string): void {
    const { file, line } = definition.at;
    this.problems.push({ message: `${file}:${line}: ${message}`, file, line });
  }
}

/**
 * Templates by name, looked up without regard to case as the client does.
 *
 * Resolving applies a definition's `inherits` list left to right, then the
 * definition itself, and does the same for every child. Typed attributes and
 * single-valued children (`<Size>` per axis, colors, `<TexCoords>`) of a later
 * definition override an earlier one's; anchors, layers, child frames, key
 * values, animations and mixins append; a script handler replaces the
 * inherited one unless its `inherit` is `prepend` (the inherited actions run
 * first) or `append` (they run after). Widget children such as
 * `NormalTexture` merge by element name with the same rules. An animation
 * group's templates give their animations first, then its own. A frame whose
 * element names a registered intrinsic applies the intrinsic first and takes
 * its widget type. `name`, `virtual` and `intrinsic` are never inherited.
 */
export class TemplateRegistry {
  private readonly byName = new Map<string, TemplateDefinition>();

  /** Registers `definition` under its name, replacing an earlier template whose name differs only in case. */
  register(definition: TemplateDefinition & { readonly name: string }): void {
    this.byName.set(definition.name.toLowerCase(), definition);
  }

  get(name: string): TemplateDefinition | null {
    return this.byName.get(name.toLowerCase()) ?? null;
  }

  /** The widget type an intrinsic named `name` builds, following intrinsics defined on other intrinsics; null when `name` is not an intrinsic. */
  intrinsicBase(name: string): string | null {
    const template = this.get(name);
    if (template?.kind !== "frame" || !template.intrinsic) return null;
    return new Resolution(this).widgetType(name, []);
  }

  /**
   * `definition` with its templates and its children's templates applied.
   * Unknown templates, cycles and templates of the wrong kind are reported
   * and skipped.
   */
  resolveFrame(definition: FrameDefinition): Resolved<FrameDefinition> {
    const resolution = new Resolution(this);
    return { definition: resolution.frame(definition, ownChain(definition)), problems: resolution.problems };
  }

  /**
   * {@link resolveFrame} for a texture or font string. A font string's
   * inherited name that is not a registered template is taken as a font
   * object name and ends up in `fontObject`, since font objects can also be
   * created from Lua.
   */
  resolveRegion(definition: RegionDefinition): Resolved<RegionDefinition> {
    const resolution = new Resolution(this);
    return { definition: resolution.region(definition, ownChain(definition)), problems: resolution.problems };
  }
}
