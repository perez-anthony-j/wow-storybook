import { GlobalStringsSchema } from "@wow-storybook/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchClientTable } from "../src/page.ts";

function answer(status: number, body: string): void {
  vi.stubGlobal("fetch", async () => new Response(body, { status }));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("fetchClientTable", () => {
  it("parses the table the server sends", async () => {
    answer(200, JSON.stringify({ OKAY: "Okay" }));
    expect(await fetchClientTable("http://preview", "t", "global-strings.json", GlobalStringsSchema)).toEqual({ OKAY: "Okay" });
  });

  it("is null when the server has no such table", async () => {
    answer(404, "not found");
    expect(await fetchClientTable("http://preview", "t", "global-strings.json", GlobalStringsSchema)).toBeNull();
  });

  it("fails on any other status", async () => {
    answer(403, "forbidden");
    await expect(fetchClientTable("http://preview", "t", "global-strings.json", GlobalStringsSchema)).rejects.toThrow(
      "http://preview/client/global-strings.json answered 403",
    );
  });
});
