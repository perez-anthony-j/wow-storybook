import type { NodeOwner } from "@wow-storybook/contracts";
import { describe, expect, it } from "vitest";
import { addonScope, findWindows } from "../src/index.ts";
import { label, node, rect, snapshot } from "./fixtures.ts";

const CLIENT: NodeOwner = { kind: "client", addon: null };
const ADDON: NodeOwner = { kind: "addon", addon: "MyAddon" };
const DEPENDENCY: NodeOwner = { kind: "dependency", addon: "LibGui" };

const frame = (id: number, owner: NodeOwner, overrides: Parameters<typeof node>[1] = {}) => node(id, { owner, strata: "MEDIUM", level: 1, ...overrides });

describe("addonScope", () => {
  const full = snapshot(
    frame(1, CLIENT, { name: "UIParent", rect: rect(0, 0, 1000, 800) }),
    frame(2, CLIENT, { name: "ClientPopup", parentId: 1, visible: false, shown: false }),
    frame(3, CLIENT, { name: "ClientChat", parentId: 1, rect: rect(0, 0, 100, 100) }),
    frame(4, ADDON, { name: "Window", parentId: 1, rect: rect(100, 100, 200, 200) }),
    frame(5, ADDON, { name: "Closed", parentId: 4, visible: false, shown: false }),
    frame(6, CLIENT, { name: "Tip", parentId: 1, rect: rect(300, 300, 50, 20), shownBy: ADDON }),
    label(7, 6, rect(302, 302, 40, 10), "tip line", { owner: CLIENT }),
    frame(8, CLIENT, { name: "Moved", parentId: 4, rect: rect(110, 110, 10, 10) }),
    frame(9, DEPENDENCY, { name: "LibShown", parentId: 1, rect: rect(0, 0, 5, 5) }),
    frame(10, DEPENDENCY, { name: "LibHidden", parentId: 1, visible: false, shown: false }),
    frame(11, CLIENT, { name: "Minimap", parentId: 1, rect: rect(800, 600, 140, 140) }),
    frame(12, ADDON, { name: "MinimapButton", parentId: 11, rect: rect(800, 600, 30, 30) }),
  );

  it("keeps the addon's nodes, its dependencies' visible ones and the client's it showed or holds, with their ancestors as context", () => {
    const { snapshot: scoped, scope } = addonScope(full);
    expect(scoped.nodes.map((entry) => entry.name ?? entry.id)).toEqual(["UIParent", "Window", "Closed", "Tip", 7, "Moved", "LibShown", "Minimap", "MinimapButton"]);
    expect(scope).toEqual({ kind: "addon", context: [1, 11], leftOut: { client: 2, dependency: 1 } });
  });
});

describe("findWindows", () => {
  it("takes the addon's visible frames under UIParent as windows, largest first, covering their visible subtree within clipping plus a margin", () => {
    const { windows, attached } = findWindows(
      snapshot(
        frame(1, CLIENT, { name: "UIParent", rect: rect(0, 0, 1000, 800) }),
        frame(2, ADDON, { name: "Small", parentId: 1, rect: rect(500, 500, 50, 50) }),
        frame(3, ADDON, { name: "Window", parentId: 1, rect: rect(100, 100, 200, 200), clipsChildren: true }),
        frame(4, ADDON, { parentId: 3, rect: rect(250, 50, 100, 100) }),
        frame(5, ADDON, { parentId: 1, visible: false, shown: false, rect: rect(0, 0, 900, 700) }),
        frame(6, ADDON, { name: "Sticking", parentId: 1, rect: rect(990, 10, 20, 20) }),
        label(7, 6, rect(980, 25, 40, 10), "out", { owner: ADDON }),
        frame(8, CLIENT, { name: "Tip", parentId: 1, rect: rect(600, 100, 10, 10), shownBy: ADDON }),
        frame(9, CLIENT, { name: "Minimap", parentId: 1, rect: rect(800, 600, 140, 140) }),
        frame(10, ADDON, { name: "MinimapButton", parentId: 9, rect: rect(800, 600, 30, 30) }),
        frame(11, ADDON, { parentId: 3, rect: rect(110, 110, 10, 10) }),
      ),
    );
    expect(windows).toEqual([
      { id: 3, rect: rect(92, 92, 216, 216) },
      { id: 2, rect: rect(492, 492, 66, 66) },
      { id: 6, rect: rect(972, 2, 28, 41) },
      { id: 8, rect: rect(592, 92, 26, 26) },
    ]);
    expect(attached).toEqual([10]);
  });

  it("finds no window when the addon shows none", () => {
    const { windows } = findWindows(
      snapshot(frame(1, CLIENT, { name: "UIParent", rect: rect(0, 0, 1000, 800) }), frame(2, ADDON, { parentId: 1, visible: false, shown: false, rect: rect(0, 0, 10, 10) })),
    );
    expect(windows).toEqual([]);
  });
});
