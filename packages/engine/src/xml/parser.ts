/**
 * An element of a parsed XML document. `line` and `column` are 1-based and
 * point at the element's `<`. Attribute values have their entities expanded.
 */
export interface XmlElement {
  readonly kind: "element";
  readonly name: string;
  readonly attributes: ReadonlyMap<string, string>;
  readonly children: readonly XmlNode[];
  readonly line: number;
  readonly column: number;
}

/**
 * Character data between tags, with entities expanded and adjacent CDATA
 * sections joined in. Text that is only whitespace is dropped.
 */
export interface XmlText {
  readonly kind: "text";
  readonly text: string;
  readonly line: number;
  readonly column: number;
}

export type XmlNode = XmlElement | XmlText;

export interface XmlDocument {
  readonly file: string;
  readonly root: XmlElement;
}

/** Raised by {@link parseXml} for input that is not well-formed. */
export class XmlSyntaxError extends Error {
  override readonly name = "XmlSyntaxError";
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly reason: string;

  constructor(file: string, line: number, column: number, reason: string) {
    super(`${file}:${line}:${column}: ${reason}`);
    this.file = file;
    this.line = line;
    this.column = column;
    this.reason = reason;
  }
}

const NAME = /[A-Za-z_:][\w.:-]*/y;
const SPACE = /[ \t\r\n]+/y;
const TEXT_END = /[<&]/g;
const ATTRIBUTE_VALUE_END = { '"': /["<&]/g, "'": /['<&]/g } as const;
const PREDEFINED_ENTITIES: ReadonlyMap<string, string> = new Map([
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["quot", '"'],
  ["apos", "'"],
]);

class Parser {
  private readonly file: string;
  private readonly text: string;
  private readonly lineStarts: number[] = [0];
  private position = 0;

  constructor(file: string, text: string) {
    this.file = file;
    this.text = text.startsWith("\uFEFF") ? text.slice(1) : text;
    for (let index = this.text.indexOf("\n"); index !== -1; index = this.text.indexOf("\n", index + 1)) this.lineStarts.push(index + 1);
  }

  document(): XmlDocument {
    this.skipMisc();
    if (this.position >= this.text.length) throw this.error(this.position, "no root element");
    if (this.text[this.position] !== "<") throw this.error(this.position, "text before the root element");
    const root = this.element();
    this.skipMisc();
    if (this.position < this.text.length) {
      throw this.error(this.position, this.text[this.position] === "<" ? "more than one root element" : "text after the root element");
    }
    return { file: this.file, root };
  }

  private skipMisc(): void {
    for (;;) {
      this.skipSpace();
      if (this.text.startsWith("<!--", this.position)) this.skipComment();
      else if (this.text.startsWith("<?", this.position)) this.skipProcessingInstruction();
      else if (this.text.startsWith("<!", this.position)) throw this.error(this.position, "markup declarations are not supported");
      else return;
    }
  }

  private element(): XmlElement {
    const start = this.position;
    this.position += 1;
    const name = this.name("element name");
    const attributes = new Map<string, string>();
    for (;;) {
      const spaced = this.skipSpace();
      if (this.text.startsWith("/>", this.position)) {
        this.position += 2;
        return { kind: "element", name, attributes, children: [], ...this.location(start) };
      }
      if (this.text[this.position] === ">") {
        this.position += 1;
        break;
      }
      if (this.position >= this.text.length) throw this.error(start, `<${name}> is not closed`);
      if (!spaced) throw this.error(this.position, `expected whitespace, ">" or "/>" in <${name}>`);
      const attributeStart = this.position;
      const attribute = this.name("attribute name");
      if (attributes.has(attribute)) throw this.error(attributeStart, `duplicate attribute "${attribute}" on <${name}>`);
      this.skipSpace();
      this.expect("=", `after attribute "${attribute}"`);
      this.skipSpace();
      attributes.set(attribute, this.attributeValue(attribute));
    }
    return { kind: "element", name, attributes, children: this.content(name, start), ...this.location(start) };
  }

  private content(name: string, start: number): XmlNode[] {
    const children: XmlNode[] = [];
    let text = "";
    let textStart = this.position;
    const flush = (): void => {
      if (text.trim() !== "") children.push({ kind: "text", text, ...this.location(textStart) });
      text = "";
    };
    for (;;) {
      if (text === "") textStart = this.position;
      if (this.position >= this.text.length) throw this.error(start, `<${name}> is not closed`);
      const character = this.text[this.position];
      if (character === "&") {
        text += this.entity();
      } else if (character !== "<") {
        TEXT_END.lastIndex = this.position;
        const end = TEXT_END.exec(this.text)?.index ?? this.text.length;
        text += this.text.slice(this.position, end);
        this.position = end;
      } else if (this.text.startsWith("</", this.position)) {
        flush();
        const closeStart = this.position;
        this.position += 2;
        const closing = this.name("element name");
        this.skipSpace();
        this.expect(">", `in </${closing}>`);
        if (closing !== name) throw this.error(closeStart, `expected </${name}>, found </${closing}>`);
        return children;
      } else if (this.text.startsWith("<!--", this.position)) {
        this.skipComment();
      } else if (this.text.startsWith("<![CDATA[", this.position)) {
        const end = this.text.indexOf("]]>", this.position);
        if (end === -1) throw this.error(this.position, "CDATA section is not closed");
        text += this.text.slice(this.position + 9, end);
        this.position = end + 3;
      } else if (this.text.startsWith("<?", this.position)) {
        this.skipProcessingInstruction();
      } else if (this.text.startsWith("<!", this.position)) {
        throw this.error(this.position, "markup declarations are not supported");
      } else {
        flush();
        children.push(this.element());
      }
    }
  }

  private attributeValue(attribute: string): string {
    const quote = this.text[this.position];
    if (quote !== '"' && quote !== "'") throw this.error(this.position, `value of attribute "${attribute}" must be quoted`);
    const start = this.position;
    this.position += 1;
    const end = ATTRIBUTE_VALUE_END[quote];
    let value = "";
    for (;;) {
      end.lastIndex = this.position;
      const match = end.exec(this.text);
      if (match === null) throw this.error(start, `value of attribute "${attribute}" is not closed`);
      value += this.text.slice(this.position, match.index).replace(/[\t\r\n]/g, " ");
      this.position = match.index;
      if (match[0] === quote) {
        this.position += 1;
        return value;
      }
      if (match[0] === "<") throw this.error(this.position, `"<" in the value of attribute "${attribute}"`);
      value += this.entity();
    }
  }

  private entity(): string {
    const start = this.position;
    const end = this.text.indexOf(";", start);
    const body = end === -1 ? "" : this.text.slice(start + 1, end);
    const decimal = /^#(\d+)$/.exec(body);
    const hex = /^#x([0-9A-Fa-f]+)$/.exec(body);
    const code = decimal?.[1] !== undefined ? Number.parseInt(decimal[1], 10) : hex?.[1] !== undefined ? Number.parseInt(hex[1], 16) : null;
    const value = code !== null && code <= 0x10ffff ? String.fromCodePoint(code) : PREDEFINED_ENTITIES.get(body);
    if (value === undefined) {
      throw this.error(start, /^[#\w]+$/.test(body) ? `unknown entity "&${body};"` : '"&" that does not start an entity');
    }
    this.position = end + 1;
    return value;
  }

  private skipComment(): void {
    const end = this.text.indexOf("-->", this.position + 4);
    if (end === -1) throw this.error(this.position, "comment is not closed");
    this.position = end + 3;
  }

  private skipProcessingInstruction(): void {
    const end = this.text.indexOf("?>", this.position + 2);
    if (end === -1) throw this.error(this.position, "processing instruction is not closed");
    this.position = end + 2;
  }

  private name(what: string): string {
    NAME.lastIndex = this.position;
    const match = NAME.exec(this.text);
    if (match === null) throw this.error(this.position, `expected ${what}`);
    this.position += match[0].length;
    return match[0];
  }

  private skipSpace(): boolean {
    SPACE.lastIndex = this.position;
    const match = SPACE.exec(this.text);
    if (match === null) return false;
    this.position += match[0].length;
    return true;
  }

  private expect(token: string, context: string): void {
    if (!this.text.startsWith(token, this.position)) throw this.error(this.position, `expected "${token}" ${context}`);
    this.position += token.length;
  }

  private location(position: number): { line: number; column: number } {
    let low = 0;
    let high = this.lineStarts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if ((this.lineStarts[middle] ?? 0) <= position) low = middle;
      else high = middle - 1;
    }
    return { line: low + 1, column: position - (this.lineStarts[low] ?? 0) + 1 };
  }

  private error(position: number, reason: string): XmlSyntaxError {
    const { line, column } = this.location(position);
    return new XmlSyntaxError(this.file, line, column, reason);
  }
}

/**
 * Parses the subset of XML that WoW UI files use: elements, attributes in
 * either quote style, text, comments, CDATA sections, the predefined and
 * numeric entities, and processing instructions such as the XML declaration,
 * which are skipped. Throws {@link XmlSyntaxError} with the 1-based line and
 * column of the problem. `file` is only used in positions and messages.
 */
export function parseXml(file: string, text: string): XmlDocument {
  return new Parser(file, text).document();
}
