import { RecordingSchema } from "@wow-storybook/contracts";
import type { Recording } from "@wow-storybook/contracts";

export type LuaPlain = null | boolean | number | string | LuaPlain[] | { [key: string]: LuaPlain };

export class SavedVariablesParseError extends Error {
  readonly line: number;

  constructor(message: string, line: number) {
    super(`line ${line}: ${message}`);
    this.name = "SavedVariablesParseError";
    this.line = line;
  }
}

export class RecordingNotFoundError extends Error {
  constructor(addon: string, story: string) {
    super(`no recording for addon "${addon}" story "${story}"`);
    this.name = "RecordingNotFoundError";
  }
}

const SIMPLE_ESCAPES: Record<string, string> = {
  a: "\x07",
  b: "\b",
  f: "\f",
  n: "\n",
  r: "\r",
  t: "\t",
  v: "\v",
  "\\": "\\",
  '"': '"',
  "'": "'",
  "\n": "\n",
};

const LONG_BRACKET_OPEN = /\[(=*)\[/y;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

const NUMBER_PATTERN = /-?(?:0[xX][0-9a-fA-F]+(?:\.[0-9a-fA-F]*)?|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/y;
const DECIMAL_ESCAPE = /\d{1,3}/y;
const IDENTIFIER_PATTERN = /[A-Za-z_][A-Za-z0-9_]*/y;

/**
 * Parses a WoW SavedVariables Lua file into a record of global name to plain
 * values. Tables whose keys are exactly 1..n (or empty) become arrays.
 */
export function parseSavedVariables(source: string): Record<string, LuaPlain> {
  let pos = 0;
  let line = 1;

  const fail: (message: string) => never = (message) => {
    throw new SavedVariablesParseError(message, line);
  };

  const advance = (count: number): void => {
    for (let i = 0; i < count; i++) {
      if (source[pos] === "\n") line++;
      pos++;
    }
  };

  const skipTrivia = (): void => {
    for (;;) {
      const ch = source[pos];
      if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
        advance(1);
      } else if (ch === "-" && source[pos + 1] === "-") {
        advance(2);
        if (readLongBracket("comment") === null) {
          while (pos < source.length && source[pos] !== "\n") pos++;
        }
      } else {
        return;
      }
    }
  };

  const peek = (): string => {
    skipTrivia();
    return source[pos] ?? "";
  };

  const expect = (ch: string): void => {
    if (peek() !== ch) fail(`expected "${ch}"`);
    advance(1);
  };

  const matchSticky = (pattern: RegExp): string | null => {
    pattern.lastIndex = pos;
    const match = pattern.exec(source);
    return match === null ? null : match[0];
  };

  const readLongBracket = (what: string): string | null => {
    const open = matchSticky(LONG_BRACKET_OPEN);
    if (open === null) return null;
    const close = `]${"=".repeat(open.length - 2)}]`;
    advance(open.length);
    const end = source.indexOf(close, pos);
    if (end === -1) return fail(`unterminated long ${what}`);
    const text = source.slice(pos, end);
    advance(end + close.length - pos);
    return text.replace(/^\r?\n/, "");
  };

  const readIdentifier = (): string | null => {
    skipTrivia();
    const text = matchSticky(IDENTIFIER_PATTERN);
    if (text !== null) advance(text.length);
    return text;
  };

  const readString = (): string => {
    const quote = source[pos];
    advance(1);
    const bytes: number[] = [];
    for (;;) {
      const ch = source[pos];
      if (ch === undefined || ch === "\n") return fail("unterminated string");
      if (ch === quote) {
        advance(1);
        return decoder.decode(Uint8Array.from(bytes));
      }
      if (ch !== "\\") {
        const codePoint = source.codePointAt(pos) ?? 0;
        const char = String.fromCodePoint(codePoint);
        bytes.push(...encoder.encode(char));
        advance(char.length);
        continue;
      }
      advance(1);
      const esc = source[pos];
      if (esc === undefined) return fail("unterminated string");
      if (esc === "\r") {
        advance(source[pos + 1] === "\n" ? 2 : 1);
        bytes.push(10);
        continue;
      }
      const simple = SIMPLE_ESCAPES[esc];
      if (simple !== undefined) {
        bytes.push(simple.charCodeAt(0));
        advance(1);
        continue;
      }
      const decimal = matchSticky(DECIMAL_ESCAPE);
      if (decimal === null) return fail(`invalid escape "\\${esc}"`);
      const code = Number(decimal);
      if (code > 255) return fail("decimal escape too large");
      bytes.push(code);
      advance(decimal.length);
    }
  };

  const readNumber = (): number => {
    const text = matchSticky(NUMBER_PATTERN);
    if (text === null) return fail("invalid number");
    advance(text.length);
    if (/^-?0[xX]/.test(text)) {
      const negative = text.startsWith("-");
      const value = Number(negative ? text.slice(1) : text);
      return negative ? -value : value;
    }
    return Number(text);
  };

  const readTable = (): LuaPlain => {
    expect("{");
    const entries = new Map<string | number, LuaPlain>();
    let nextIndex = 1;
    for (;;) {
      const ch = peek();
      if (ch === "}") {
        advance(1);
        break;
      }
      if (ch === "") return fail("unterminated table");
      if (ch === "[" && source[pos + 1] !== "[" && source[pos + 1] !== "=") {
        advance(1);
        const key = readValue();
        expect("]");
        expect("=");
        const value = readValue();
        if (typeof key !== "string" && typeof key !== "number") return fail("table key must be a string or number");
        if (value !== null) entries.set(key, value);
      } else {
        const save = { pos, line };
        const name = readIdentifier();
        if (name !== null && peek() === "=" && source[pos + 1] !== "=") {
          advance(1);
          const value = readValue();
          if (value !== null) entries.set(name, value);
        } else {
          pos = save.pos;
          line = save.line;
          const value = readValue();
          if (value !== null) entries.set(nextIndex, value);
          nextIndex++;
        }
      }
      const sep = peek();
      if (sep === "," || sep === ";") advance(1);
      else if (sep !== "}") fail('expected "," or "}"');
    }
    return tableToPlain(entries);
  };

  function readValue(): LuaPlain {
    const ch = peek();
    if (ch === "{") return readTable();
    if (ch === '"' || ch === "'") return readString();
    if (ch === "[") return readLongBracket("string") ?? fail('unexpected "["');
    if (ch === "-" || ch === "." || (ch >= "0" && ch <= "9")) return readNumber();
    const word = readIdentifier();
    if (word === "true") return true;
    if (word === "false") return false;
    if (word === "nil") return null;
    return fail(word === null ? `unexpected "${ch}"` : `unexpected identifier "${word}"`);
  }

  const globals: Record<string, LuaPlain> = {};
  for (;;) {
    if (peek() === "") return globals;
    const name = readIdentifier();
    if (name === null) fail(`unexpected "${peek()}"`);
    expect("=");
    globals[name] = readValue();
  }
}

function tableToPlain(entries: Map<string | number, LuaPlain>): LuaPlain {
  const array: LuaPlain[] = [];
  for (let i = 1; i <= entries.size; i++) {
    const value = entries.get(i);
    if (value === undefined) break;
    array.push(value);
  }
  if (array.length === entries.size) return array;
  const object: { [key: string]: LuaPlain } = {};
  for (const [key, value] of entries) object[String(key)] = value;
  return object;
}

function isRecord(value: LuaPlain | undefined): value is { [key: string]: LuaPlain } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Extracts `PreviewRecorderDB.recordings[addon][story]` from a SavedVariables
 * file, turning `rect = false` into null, and validates it.
 */
export function readRecording(source: string, addon: string, story: string): Recording {
  const raw = parseSavedVariables(source)["PreviewRecorderDB"];
  const recordings = isRecord(raw) ? raw["recordings"] : undefined;
  const byAddon = isRecord(recordings) ? recordings[addon] : undefined;
  const recording = isRecord(byAddon) ? byAddon[story] : undefined;
  if (!isRecord(recording)) throw new RecordingNotFoundError(addon, story);
  const frames = recording["frames"];
  const normalized = Array.isArray(frames)
    ? frames.map((frame) => (isRecord(frame) && frame["rect"] === false ? { ...frame, rect: null } : frame))
    : frames;
  return RecordingSchema.parse({ ...recording, frames: normalized });
}
