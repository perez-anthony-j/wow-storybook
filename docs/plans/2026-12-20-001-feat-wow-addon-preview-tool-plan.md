# feat: WoW addon preview tool

Origin: `docs/brainstorms/2026-12-20-wow-addon-storybook-requirements.md`. Depth: Deep. On approval this moves to `docs/plans/2026-12-20-001-feat-wow-addon-preview-tool-plan.md`.

## Summary

Build a TypeScript engine that runs addon Lua against an imitation of the WoW Forever frame system, solves layout itself, and paints the result in a browser page. The agent command drives that same page headlessly. Slice 1 (U1-U5) delivers the agent command for plain `CreateFrame` addons. Templates, interaction, the browser viewer, and the in-game truth check follow.

## Key technical decisions

- **One engine, always in a browser page.** The CLI launches headless Chromium on the same page the human sees. Text measurement then uses the game's own font files in both paths, so the report and the viewer cannot disagree.
- **The engine solves anchors; CSS does not.** Frames are painted as absolutely positioned elements from solved rectangles. The layout report (R12, R13) reads the same numbers the painter uses.
- **Real Lua 5.1 compiled to WebAssembly, through the `wasmoon-lua5.1` package's raw C API.** WoW addons depend on 5.1 semantics (`setfenv`, `unpack`, varargs). A 5.3/5.4 runtime would produce errors the game does not.
- **Load Blizzard's own template XML and Lua, not hand-written copies.** This is what makes R22 and R23 a re-run of one command. It costs a larger API surface, so Blizzard files load from an allowlist that grows.
- **Client data is read from the install's game archives.** The extract command reads interface code, textures, and fonts out of the archives, converts textures, and builds the API name list. The install's `Fonts` folder holds only glyph caches, and the console export commands work only at the login screen and are unconfirmed on current clients, so neither is the primary path.
- **Stories and fakes are Lua files beside the addon:** `stories/<name>.story.lua` and `stories/fakes/*.lua`. Shipped fakes live in the tool and load first.
- **Recordings travel through saved variables.** The companion addon writes frame rectangles there; the compare command reads the file from the install.

## Implementation units

### U1. Workspace and Lua 5.1 runtime
- Goal: pnpm TypeScript workspace; Lua 5.1 running in WebAssembly with a host bridge. Files: `package.json`, `packages/engine/src/lua/`, `packages/engine/test/lua.test.ts`.
- Tests: `setfenv` and `unpack` exist; a Lua error surfaces to the host with file and line; a host function is callable from Lua.

### U2. Frame model and anchor solver
- Goal: Frame, Texture, FontString, `SetPoint`, size, scale, strata, level, visibility. Requirements: R5, R6. Depends on U1. Files: `packages/engine/src/frames/`, `packages/engine/test/anchors.test.ts`.
- Tests: two-point anchoring derives size; a child anchored to a hidden parent's sibling resolves; circular anchors report an error; an unsized fontstring takes its text width; `SetHeight(nil)` raises.

### U3. Addon loader and strict API
- Goal: TOC parsing, load order, `addonName, ns` varargs, load and login events, saved variables, slash commands, errors on unimplemented globals and `C_*` members. Requirements: R1, R7, R8. Depends on U2. Files: `packages/engine/src/loader/`, `packages/engine/test/loader.test.ts`.
- Tests: files run in TOC order; Covers AE1, a throw mid-construction leaves earlier children in place and records call and line; Covers AE2, an unimplemented `C_Item.GetItemInfo` raises a named error.

### U4. Stories and fakes
- Goal: run a story after load; layer shipped fakes, then addon fakes. Requirements: R2, R3, R9, R10. Depends on U3. Files: `packages/engine/src/stories/`, `packages/fakes/`, `packages/engine/test/stories.test.ts`.
- Tests: a story seeds saved variables before load events; a story fires a game event; an addon fake overrides a shipped fake; AE2's second half passes once a fake exists.

### U5. Renderer, layout report, agent command
- Goal: paint solved rectangles; `preview <addon> <story>` returns a PNG and a report. Requirements: R11-R14. Depends on U4. Files: `packages/renderer/`, `packages/cli/src/preview.ts`, `packages/cli/test/preview.test.ts`.
- Tests: the report lists every frame with its rectangle; Covers AE3, two overlapping labels are listed as overlapping; a child outside its clipping parent is listed as clipped; the command exits non-zero when Lua errors occurred and still writes the PNG.

### U6. Client data extraction and templates
- Goal: `extract` reads the install's game archives; XML loader; `CreateFrame` template inheritance; API name list. Requirements: R4, R22-R24. Depends on U3. Files: `packages/cli/src/extract.ts`, `packages/engine/src/xml/`, `packages/engine/test/templates.test.ts`.
- Tests: Covers AE5, a stock button template yields its child regions and size; a missing export fails with the step the user must run; a second extract replaces the first; CI fails if a Blizzard file is tracked.

### U7. Widgets and input
- Goal: Button, CheckButton, EditBox, ScrollFrame, Slider; pointer and keyboard events run script handlers; `OnUpdate` and timers tick. Requirements: R16. Depends on U5. Files: `packages/engine/src/widgets/`, `packages/engine/test/input.test.ts`.
- Tests: a click runs `OnClick` on the topmost mouse-enabled frame by strata and level; typing updates an EditBox and fires `OnTextChanged`; dragging moves a movable frame.

### U8. Browser viewer
- Goal: dev server, re-run on save, frame inspector, error panel. Requirements: R15, R17, R18. Depends on U7. Files: `packages/viewer/`, `packages/viewer/test/reload.test.ts`.
- Tests: saving a Lua file re-runs the story; selecting a frame shows name, anchors, size, parent chain; an error appears in the panel with its line.

### U9. Companion recorder and compare
- Goal: in-game addon records frame rectangles for a story; `compare` reports differences. Requirements: R19-R21. Depends on U5. Files: `companion/PreviewRecorder/`, `packages/cli/src/compare.ts`, `packages/cli/test/compare.test.ts`.
- Tests: Covers AE4, a 12-unit offset is reported by frame name; frames the client refuses to measure are marked unknown, not different; a recording from another client build is rejected.

### U10. Documentation and release
- Goal: install and first-preview guide, license, published package. Requirements: R25. Depends on U6, U8, U9. Files: `README.md`, `docs/getting-started.md`. Test expectation: none, documentation only.

### U11. Shared contracts
- Goal: the interfaces every other unit codes against, written before any agent starts: Lua host bridge, frame-tree and rectangle schema, layout report schema, recording schema, story and fake file conventions. Files: `packages/contracts/src/`, `packages/contracts/test/schema.test.ts`.
- Tests: sample report and recording fixtures validate against their schemas.

### U12. Layout analysis (split from U5)
- Goal: overlap, clipping, and tree listing computed from a frame tree that matches the U11 schema, with no renderer or Lua needed. Requirements: R12, R13. Depends on U11. Files: `packages/report/src/`, `packages/report/test/analysis.test.ts`.
- Tests: AE3's overlap case from a fixture tree; hidden frames are excluded; a parent and its own child are not reported as overlapping.

### U13. Shipped fakes (split from U4)
- Goal: fakes for the APIs the author's addons call most, one file per API group. Requirements: R9. Depends on U4. Files: `packages/fakes/<group>.lua`, `packages/fakes/test/`.
- Tests: each fake returns the same shape of values the real call does, as used by installed addons.

### U14. Research spikes
- Goal: answer the open questions below with evidence before the units that depend on them. No product code. Output: findings folded into this plan.

## Orchestration

Fable orchestrates and writes no feature code after wave 0. It owns U11, hands each agent a brief with its unit, its files, and the contracts, integrates results, runs the full test suite between waves, and decides contract changes. Agents never edit files outside their unit's file list. A contract change is requested from the orchestrator, not made.

Model by task shape:
- Opus: units where a subtle mistake corrupts everything downstream. U1, U2, U3, the template half of U6.
- Sonnet: well-specified building against a contract. U4, U5, U7, U8, U9, U12, the extract half of U6.
- Haiku: narrow, repetitive, or lookup work. U13 (one agent per API group), U10, U14 lookups in the installed addons.
- The existing `wow-addon-lua` agent writes the companion addon in U9 and reviews U13 fakes against this client's API.

Waves, each run in parallel, each followed by an Opus review of that wave's changes and an orchestrator integration pass:
- Wave 0, orchestrator alone: workspace scaffold from U1, U11 contracts.
- Wave 1: U1 Lua runtime, U2 anchor solver, U12 layout analysis, U9 recorder addon and compare, U14 spikes. None of these depend on each other; all depend only on U11.
- Wave 2: U3 loader, U5 renderer and command, U6 extract half.
- Wave 3: U4 stories, then U13 fakes fanned out; U6 template half; U7 widgets. Slice 1 is usable once U4 lands.
- Wave 4: U8 viewer, U10 documentation.

Gate after wave 2: the orchestrator runs one of the author's real addons through the command and reports what failed before wave 3 starts.

Commits stay with the author. The directory is not a git repository yet; agents share one working tree and stay apart by file ownership. Initializing git before wave 0 would let each wave be reviewed as a diff.

## Scope boundaries

Carried from origin unchanged: story browser, Blizzard-frame reskins, live game-data displays, other clients, and flagging APIs absent from the client are deferred. A game emulator, pixel accuracy, and hosting Blizzard assets are outside the product.

## Open questions

- Which archive reader: a pure Node package that fetches by content key, or native bindings that open the local install? U6 decides after reading both against the `_forever_` install.
- The texture decoder candidate had its last release in February 2024. U6 checks it against this client's textures before depending on it.
- Can the companion addon read rectangles for all addon frames, given the client's secret-value restrictions?
- Layout tolerance for the truth check. Proposed: 0.5 UI units.
- wowless (MIT) publishes per-client API tables with a `wowf` set. Candidate source for the client's API name list in U6; its vendored parts need a licence check first.
- The anchor solver rests on eleven client rules its author was unsure of. The recorder addon has to be run in the game to settle them.

## Risks

- Blizzard template Lua pulls in more API than expected, and U6 grows. Mitigation: allowlist, and slice 1 ships without it.
- Text metrics differ enough from the game to shift layout. Mitigation: U9 measures it early on fontstring-heavy stories.
