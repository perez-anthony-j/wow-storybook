export interface LuaTable {
  fields: Map<string, LuaValue>;
  items: LuaValue[];
}

export type LuaValue = string | number | boolean | null | LuaTable;

type Token =
  | { kind: "string"; value: string }
  | { kind: "number"; value: number }
  | { kind: "word"; value: string }
  | { kind: "punct"; value: string };

const ESCAPES: Record<string, string> = { n: "\n", t: "\t", r: "\r", "\\": "\\", '"': '"', "'": "'" };
const NUMBER = /^(0[xX][0-9a-fA-F]+|\d+\.?\d*([eE][+-]?\d+)?|\.\d+)/;
const WORD = /^[A-Za-z_][A-Za-z0-9_]*/;

function longBracketAt(source: string, at: number): { level: number; bodyStart: number } | null {
  if (source[at] !== "[") {
    return null;
  }
  let level = 0;
  while (source[at + 1 + level] === "=") {
    level += 1;
  }
  return source[at + 1 + level] === "[" ? { level, bodyStart: at + 2 + level } : null;
}

function readLongBracket(source: string, bodyStart: number, level: number): { body: string; next: number } {
  const close = `]${"=".repeat(level)}]`;
  const end = source.indexOf(close, bodyStart);
  const stop = end === -1 ? source.length : end;
  return { body: source.slice(bodyStart, stop), next: stop + close.length };
}

export function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let at = 0;
  while (at < source.length) {
    const char = source[at] ?? "";
    if (/\s/.test(char)) {
      at += 1;
      continue;
    }
    if (source.startsWith("--", at)) {
      const long = longBracketAt(source, at + 2);
      if (long !== null) {
        at = readLongBracket(source, long.bodyStart, long.level).next;
      } else {
        const end = source.indexOf("\n", at);
        at = end === -1 ? source.length : end + 1;
      }
      continue;
    }
    const long = longBracketAt(source, at);
    if (long !== null) {
      const { body, next } = readLongBracket(source, long.bodyStart, long.level);
      tokens.push({ kind: "string", value: body });
      at = next;
      continue;
    }
    if (char === '"' || char === "'") {
      let value = "";
      at += 1;
      while (at < source.length && source[at] !== char) {
        if (source[at] === "\\") {
          at += 1;
          value += ESCAPES[source[at] ?? ""] ?? source[at] ?? "";
        } else {
          value += source[at];
        }
        at += 1;
      }
      at += 1;
      tokens.push({ kind: "string", value });
      continue;
    }
    const rest = source.slice(at, at + 64);
    const number = NUMBER.exec(rest);
    if (number !== null) {
      tokens.push({ kind: "number", value: Number(number[0]) });
      at += number[0].length;
      continue;
    }
    const word = WORD.exec(rest);
    if (word !== null) {
      tokens.push({ kind: "word", value: word[0] });
      at += word[0].length;
      continue;
    }
    tokens.push({ kind: "punct", value: char });
    at += 1;
  }
  return tokens;
}

class Parser {
  private at = 0;
  private readonly tokens: Token[];

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  topLevelTables(): { name: string; table: LuaTable }[] {
    const found: { name: string; table: LuaTable }[] = [];
    while (this.at < this.tokens.length) {
      const [local, name, equals, open] = this.tokens.slice(this.at, this.at + 4);
      if (
        local?.kind === "word" &&
        local.value === "local" &&
        name?.kind === "word" &&
        equals?.kind === "punct" &&
        equals.value === "=" &&
        open?.kind === "punct" &&
        open.value === "{"
      ) {
        this.at += 3;
        found.push({ name: name.value, table: this.table() });
      } else {
        this.at += 1;
      }
    }
    return found;
  }

  private peek(offset = 0): Token | undefined {
    return this.tokens[this.at + offset];
  }

  private isPunct(value: string, offset = 0): boolean {
    const token = this.peek(offset);
    return token?.kind === "punct" && token.value === value;
  }

  private table(): LuaTable {
    const table: LuaTable = { fields: new Map(), items: [] };
    this.at += 1;
    while (this.at < this.tokens.length && !this.isPunct("}")) {
      const token = this.peek();
      if (token?.kind === "word" && this.isPunct("=", 1) && !this.isPunct("=", 2)) {
        this.at += 2;
        table.fields.set(token.value, this.value());
      } else if (this.isPunct("[") && this.peek(1)?.kind === "string" && this.isPunct("]", 2) && this.isPunct("=", 3)) {
        const key = this.peek(1);
        this.at += 4;
        table.fields.set(key?.kind === "string" ? key.value : "", this.value());
      } else {
        table.items.push(this.value());
      }
      if (this.isPunct(",") || this.isPunct(";")) {
        this.at += 1;
      }
    }
    this.at += 1;
    return table;
  }

  private value(): LuaValue {
    const token = this.peek();
    if (token === undefined) {
      return null;
    }
    const next = this.peek(1);
    const endsHere = next === undefined || (next.kind === "punct" && [",", ";", "}"].includes(next.value));
    if (token.kind === "string" && endsHere) {
      this.at += 1;
      return token.value;
    }
    if (token.kind === "number" && endsHere) {
      this.at += 1;
      return token.value;
    }
    const after = this.peek(2);
    if (token.kind === "punct" && token.value === "-" && next?.kind === "number" && (after === undefined || (after.kind === "punct" && [",", ";", "}"].includes(after.value)))) {
      this.at += 2;
      return -next.value;
    }
    if (token.kind === "word" && endsHere && (token.value === "true" || token.value === "false")) {
      this.at += 1;
      return token.value === "true";
    }
    if (token.kind === "punct" && token.value === "{") {
      return this.table();
    }
    this.skipExpression();
    return null;
  }

  private skipExpression(): void {
    let depth = 0;
    while (this.at < this.tokens.length) {
      const token = this.peek();
      if (token?.kind === "punct") {
        if (depth === 0 && [",", ";", "}"].includes(token.value)) {
          return;
        }
        if (["{", "(", "["].includes(token.value)) {
          depth += 1;
        } else if (["}", ")", "]"].includes(token.value)) {
          depth -= 1;
        }
      }
      this.at += 1;
    }
  }
}

export function parseTopLevelTables(source: string): { name: string; table: LuaTable }[] {
  return new Parser(tokenize(source)).topLevelTables();
}

export function isTable(value: LuaValue | undefined): value is LuaTable {
  return typeof value === "object" && value !== null;
}
