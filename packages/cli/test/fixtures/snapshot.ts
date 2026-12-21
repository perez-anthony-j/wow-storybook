import type { FrameNode, LuaErrorRecord, PreviewResult } from "@wow-storybook/contracts";

function node(overrides: Partial<FrameNode> & Pick<FrameNode, "id" | "objectType">): FrameNode {
  return {
    name: null,
    parentId: null,
    rect: null,
    anchors: [],
    shown: true,
    visible: true,
    alpha: 1,
    effectiveScale: 1,
    strata: null,
    level: null,
    drawLayer: null,
    subLevel: null,
    clipsChildren: false,
    mouseEnabled: false,
    text: null,
    textColor: null,
    font: null,
    fontHeight: null,
    fontFlags: null,
    stringWidth: null,
    stringHeight: null,
    justifyH: null,
    justifyV: null,
    texture: null,
    atlas: null,
    colorTexture: null,
    texCoords: null,
    vertexColor: null,
    line: null,
    ...overrides,
  };
}

export const LUA_ERROR: LuaErrorRecord = {
  message: "attempt to index a nil value",
  file: "Fixture/Main.lua",
  line: 7,
  call: null,
  stack: null,
  phase: "story",
};

export function fixtureResult(story: string | null, errors: LuaErrorRecord[]): PreviewResult {
  return {
    addon: "Fixture",
    story,
    errors,
    notModelled: [{ what: "<Animations>", file: "Fixture/Frames.xml", line: 4, count: 2 }],
    snapshot: {
      screen: { width: 1365.33, height: 768 },
      nodes: [
        node({
          id: 1,
          name: "FixturePanel",
          objectType: "Frame",
          rect: { left: 400, bottom: 300, width: 300, height: 200 },
          strata: "MEDIUM",
          level: 1,
        }),
        node({
          id: 2,
          objectType: "Texture",
          parentId: 1,
          rect: { left: 400, bottom: 300, width: 300, height: 200 },
          drawLayer: "BACKGROUND",
          subLevel: 0,
          colorTexture: { r: 0.1, g: 0.2, b: 0.6, a: 0.9 },
        }),
        node({
          id: 3,
          name: "FixtureTitle",
          objectType: "FontString",
          parentId: 1,
          rect: { left: 420, bottom: 440, width: 160, height: 24 },
          drawLayer: "ARTWORK",
          subLevel: 0,
          text: "|cffffd100Fixture|r Title",
          textColor: { r: 1, g: 1, b: 1, a: 1 },
          fontHeight: 16,
          justifyH: "LEFT",
          justifyV: "MIDDLE",
        }),
        node({
          id: 4,
          name: "FixtureSubtitle",
          objectType: "FontString",
          parentId: 1,
          rect: { left: 430, bottom: 436, width: 160, height: 24 },
          drawLayer: "ARTWORK",
          subLevel: 1,
          text: "Overlapping subtitle",
          textColor: { r: 0.8, g: 0.8, b: 0.8, a: 1 },
          fontHeight: 12,
          justifyH: "LEFT",
          justifyV: "MIDDLE",
        }),
      ],
    },
  };
}
