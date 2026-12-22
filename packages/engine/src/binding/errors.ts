import {
  CLIENT_ADDONS_DIRECTORY,
  type LuaCallResult,
  type LuaErrorRecord,
  type LuaFunctionRef,
  type LuaRuntime,
  type LuaValue,
  type NotModelled,
} from "@wow-storybook/contracts";

export type Phase = LuaErrorRecord["phase"];
type LuaError = NonNullable<LuaCallResult["error"]>;

const POSITION = /^(.+?):(\d+): /s;
const NIL_ACCESS = /attempt to (call|index) (global|field|method|local|upvalue) '([^']+)' \(a nil value\)/;
const TRACEBACK_LINE = /^\s*(.+?):(\d+):/;
const SHORTENED_FRAME = /^(\s*)(\.\.\.[^:\n]+):/gm;

/** Whether `file` is one of the client's own files. */
export function isClientFile(file: string): boolean {
  return file.startsWith(`${CLIENT_ADDONS_DIRECTORY}/`);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * What a preview run met that the tool does not implement. Records with the
 * same description and location are collapsed and counted.
 */
export class NotModelledLog {
  private readonly byKey = new Map<string, NotModelled>();

  get records(): NotModelled[] {
    return [...this.byKey.values()].map((entry) => ({ ...entry }));
  }

  record(what: string, file: string | null, line: number | null): void {
    const key = JSON.stringify([what, file, line]);
    const existing = this.byKey.get(key);
    if (existing === undefined) this.byKey.set(key, { what, file, line, count: 1 });
    else existing.count += 1;
  }
}

/**
 * Every Lua error of one preview run, tagged with the phase that was running.
 * Errors that name no failing call get one from Lua's own message about a nil
 * value: the global, method or field name, with a field qualified by the
 * dotted path in front of it on the failing source line when that path
 * starts at a global table.
 *
 * Errors raised by the client's own code go to `clientRecords` instead of
 * `records`: every error recorded while `loadingClient` says the client's
 * addons are loading or inside {@link duringClient}, and every error located
 * in a client file, whatever code called it. A stack keeps
 * the addon code that led to such an error; its shortened chunk names are
 * replaced by the full ones.
 */
export class ErrorLog {
  readonly records: LuaErrorRecord[] = [];
  readonly clientRecords: LuaErrorRecord[] = [];
  private readonly lua: LuaRuntime;
  private readonly sources = new Map<string, string>();
  private readonly resolved = new Map<string, string>();
  private current: Phase = "load";
  private readonly loadingClient: () => boolean;
  private inClient = false;

  constructor(lua: LuaRuntime, loadingClient: () => boolean) {
    this.lua = lua;
    this.loadingClient = loadingClient;
  }

  get phase(): Phase {
    return this.current;
  }

  run(phase: Phase, source: string, chunkName: string, args: LuaValue[] = []): LuaCallResult {
    this.sources.set(chunkName, source);
    return this.during(phase, () => this.lua.run(source, chunkName, args));
  }

  call(phase: Phase, fn: LuaFunctionRef, args: LuaValue[]): LuaCallResult {
    return this.during(phase, () => this.lua.call(fn, args));
  }

  record(error: LuaError, phase: Phase = this.current): void {
    const stack = error.stack === null ? null : error.stack.replace(SHORTENED_FRAME, (_, indent: string, file: string) => `${indent}${this.resolveFile(file)}:`);
    const record = { ...error, stack, call: error.call ?? this.missingName(error), phase };
    const client = this.loadingClient() || this.inClient || (record.file !== null && isClientFile(record.file));
    (client ? this.clientRecords : this.records).push(record);
  }

  /** Runs `action`, filing every error it records as the client's. */
  duringClient(action: () => void): void {
    const previous = this.inClient;
    this.inClient = true;
    try {
      action();
    } finally {
      this.inClient = previous;
    }
  }

  /** Records `message` raised from Lua with traceback `stack`, taking file and line from the message. */
  recordMessage(message: string, stack: string | null): void {
    const match = POSITION.exec(message);
    const file = match === null ? null : this.resolveFile(match[1] ?? "");
    this.record({ message, file, line: match === null ? null : Number(match[2]), call: null, stack });
  }

  /** Records `message` at the first frame of `stack`, a traceback from `debugstack`. */
  recordAt(message: string, call: string, stack: string): void {
    const at = this.locate(stack);
    if (at === null) this.record({ message, file: null, line: null, call, stack });
    else this.record({ message: `${at.file}:${at.line}: ${message}`, file: at.file, line: at.line, call, stack });
  }

  /** The file and line of the first frame of `stack`, a traceback from `debugstack`, with a shortened chunk name resolved to the full one. */
  locate(stack: string): { file: string; line: number } | null {
    const match = TRACEBACK_LINE.exec(stack);
    return match === null ? null : { file: this.resolveFile(match[1] ?? ""), line: Number(match[2]) };
  }

  private during(phase: Phase, action: () => LuaCallResult): LuaCallResult {
    const previous = this.current;
    this.current = phase;
    const result = action();
    this.current = previous;
    if (result.error !== null) this.record(result.error, phase);
    return result;
  }

  /** `file` as a traceback names it, with a chunk name shortened to `...<tail>` replaced by the full name of a chunk run so far that ends in that tail. */
  resolveFile(file: string): string {
    if (!file.startsWith("...")) return file;
    const known = this.resolved.get(file);
    if (known !== undefined) return known;
    const tail = file.slice(3);
    for (const name of this.sources.keys()) {
      if (!name.endsWith(tail)) continue;
      this.resolved.set(file, name);
      return name;
    }
    return file;
  }

  private missingName(error: LuaError): string | null {
    const match = NIL_ACCESS.exec(error.message);
    if (match === null) return null;
    const [, , kind, name = ""] = match;
    if (kind !== "field") return name;
    const prefix = this.fieldPrefix(error, name);
    return prefix === null ? name : `${prefix}.${name}`;
  }

  private fieldPrefix(error: LuaError, name: string): string | null {
    if (error.file === null || error.line === null) return null;
    const line = this.sources.get(error.file)?.split(/\r?\n/)[error.line - 1];
    if (line === undefined) return null;
    const pattern = new RegExp(`(?<![\\w.:])([A-Za-z_]\\w*(?:\\.[A-Za-z_]\\w*)*)\\s*\\.\\s*${escapeRegExp(name)}\\b`);
    const path = pattern.exec(line)?.[1];
    if (path === undefined) return null;
    const root = this.lua.getGlobal(path.split(".")[0] ?? "");
    return root !== null && typeof root === "object" && root.kind === "table" ? path : null;
  }
}
