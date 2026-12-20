import { describe, expect, it } from "vitest";
import { parseBuildInfo } from "../src/build-info.ts";

const BUILD_INFO = [
  "Branch!STRING:0|Active!DEC:1|Build Key!HEX:16|Version!STRING:0|Product!STRING:0",
  "us|1|aaaa|1.15.9.71313|wow_classic_era",
  "us|0|bbbb|1.60.1.71542|wowf",
  "",
].join("\r\n");

describe("parseBuildInfo", () => {
  it("reads product, version, branch and active flag by header name", () => {
    expect(parseBuildInfo(BUILD_INFO)).toEqual([
      { product: "wow_classic_era", version: "1.15.9.71313", branch: "us", active: true },
      { product: "wowf", version: "1.60.1.71542", branch: "us", active: false },
    ]);
  });

  it("returns nothing for an empty file", () => {
    expect(parseBuildInfo("")).toEqual([]);
  });
});
