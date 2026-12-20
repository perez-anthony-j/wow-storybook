import { describe, expect, it } from "vitest";
import { parseColorEscapes } from "../src/colorEscapes.ts";

describe("parseColorEscapes", () => {
  it("returns plain text as one uncoloured segment", () => {
    expect(parseColorEscapes("hello")).toEqual([{ text: "hello", color: null }]);
  });

  it("colours the run between |c and |r", () => {
    expect(parseColorEscapes("a |cffff8000orange|r b")).toEqual([
      { text: "a ", color: null },
      { text: "orange", color: "rgba(255, 128, 0, 1)" },
      { text: " b", color: null },
    ]);
  });

  it("reads alpha from the first byte", () => {
    expect(parseColorEscapes("|c80ff0000x")).toEqual([{ text: "x", color: "rgba(255, 0, 0, 0.502)" }]);
  });

  it("turns |n into a newline and || into a pipe", () => {
    expect(parseColorEscapes("one|ntwo||three")).toEqual([{ text: "one\ntwo|three", color: null }]);
  });

  it("replaces an open colour with the next one", () => {
    expect(parseColorEscapes("|cff00ff00a|cff0000ffb")).toEqual([
      { text: "a", color: "rgba(0, 255, 0, 1)" },
      { text: "b", color: "rgba(0, 0, 255, 1)" },
    ]);
  });

  it("keeps a malformed escape as literal text", () => {
    expect(parseColorEscapes("|cxyz")).toEqual([{ text: "|cxyz", color: null }]);
  });
});
