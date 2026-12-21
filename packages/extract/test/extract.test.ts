import { describe, expect, it } from "vitest";
import { interfaceVersionFromBuild } from "../src/extract.ts";

describe("interfaceVersionFromBuild", () => {
  it.each([
    ["1.60.1.71542", 16001],
    ["1.15.9.71313", 11509],
    ["12.1.7.71586", 120107],
  ])("maps %s to %i", (build, expected) => {
    expect(interfaceVersionFromBuild(build)).toBe(expected);
  });
});
