import { WidgetError } from "./errors.ts";

function luaNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isNaN(value) ? null : value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

export function checkNumber(value: unknown, usage: string): number {
  const parsed = luaNumber(value);
  if (parsed === null) throw new WidgetError(usage);
  return parsed;
}

export function optionalNumber(value: unknown, fallback: number, usage: string): number {
  return value === undefined || value === null ? fallback : checkNumber(value, usage);
}

export function optionalString(value: unknown, usage: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value === "string") return value;
  throw new WidgetError(usage);
}

export function checkEnum<T extends string>(value: unknown, options: readonly T[], message: string): T {
  if (typeof value === "string") {
    const upper = value.toUpperCase();
    const match = options.find((option) => option === upper);
    if (match !== undefined) return match;
  }
  throw new WidgetError(message);
}

export function luaTruthy(value: unknown): boolean {
  return value !== undefined && value !== null && value !== false;
}
