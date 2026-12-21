# Architecture and decisions for review

Status on 2026-12-20: waves 0 and 1 are committed. Wave 2 is in progress. Every decision below was made by the orchestrating agent without sign-off, unless marked otherwise. Each one lists what it would cost to change.

## System overview

```mermaid
flowchart TB
  subgraph Inputs
    A[Addon folder<br/>TOC, Lua, XML]
    S[Story script<br/>stories/name.story.lua]
    F[Fakes<br/>shipped and addon-local]
    C[Client data<br/>extracted from the install]
  end

  subgraph Page[Browser page, headed or headless]
    L[Lua 5.1 runtime<br/>WebAssembly]
    LD[Addon loader<br/>TOC order, events, strict API]
    FS[Frame system<br/>anchor solver]
    TM[Text measurer<br/>browser font metrics]
    P[Painter<br/>DOM from solved rectangles]
  end

  SNAP[(Frame snapshot<br/>flat node list with rectangles)]
  R[Layout analysis<br/>overlaps, clipping, unresolved]
  OUT1[PNG screenshot]
  OUT2[Layout report<br/>text and JSON]

  A --> LD
  S --> LD
  F --> LD
  C --> LD
  LD --> L
  L --> FS
  TM --> FS
  FS --> SNAP
  SNAP --> P
  SNAP --> R
  P --> OUT1
  R --> OUT2
```

The frame snapshot is the boundary. The engine produces it. The painter, the report, and the truth check consume it and know nothing about Lua.

## Packages

```mermaid
flowchart TB
  contracts[contracts<br/>schemas and interfaces]
  engine[engine<br/>Lua runtime, frames, loader]
  report[report<br/>layout analysis, text]
  renderer[renderer<br/>painter, page]
  extract[extract<br/>client data from archives]
  cli[cli<br/>preview, compare]
  companion[companion/PreviewRecorder<br/>in-game addon, Lua]

  engine --> contracts
  report --> contracts
  renderer --> contracts
  renderer --> engine
  cli --> contracts
  cli --> report
  cli --> renderer
  extract -.-> contracts
  companion -. recording file .-> cli
```

## Agent preview command

```mermaid
sequenceDiagram
  participant Agent
  participant CLI as preview command
  participant Server as local server
  participant Page as headless Chromium page
  participant Engine

  Agent->>CLI: preview addonDir --story name
  CLI->>Server: start on a free port
  CLI->>Page: open page with addon and story
  Page->>Server: fetch TOC, Lua, story, fakes
  Page->>Engine: runPreview
  Engine-->>Page: snapshot and Lua errors
  Page->>Page: paint snapshot
  CLI->>Page: read result, take screenshot
  CLI->>CLI: analyse layout, format report
  CLI-->>Agent: PNG, report text, exit code 1 if Lua errors
```

## Truth check

```mermaid
flowchart TB
  G[Game client<br/>addon in a chosen state] --> REC[PreviewRecorder addon<br/>/previewrecord Addon story]
  REC --> SV[SavedVariables file<br/>written on reload or logout]
  SV --> PARSE[SavedVariables parser]
  PARSE --> CMP[compare]
  PREV[Preview snapshot<br/>same addon and story] --> CMP
  CMP --> DIFF[Differences by frame path<br/>moved, resized, missing, unknown]
```

Frames are matched by path: the global name if there is one, otherwise the nearest named ancestor plus `.c<N>` for child frames and `.r<N>` for regions.

## Delivery

```mermaid
flowchart TB
  M[main<br/>gitignore only] --> W0[wave-0-foundation<br/>scaffold, docs, contracts]
  W0 --> W1[wave-1-core<br/>Lua runtime, solver, report, compare, recorder]
  W1 --> W2[wave-2<br/>loader, renderer and command, extraction]
  W2 --> W3[wave-3<br/>stories, fakes, templates, widgets]
  W3 --> W4[wave-4<br/>viewer, documentation]
```

Branches are stacked. Each finished unit is one commit. Nothing merges to `main` without you.

## Decisions

### Tooling

| # | Decision | Chosen | Alternatives | Why | Cost to change |
|---|---|---|---|---|---|
| 1 | Package manager | pnpm 12 workspace | npm workspaces, yarn | Already installed here; `workspace:*` links packages without publishing; strict dependency isolation | Low. Swap the lockfile and the `workspace:*` specifiers |
| 2 | Repository shape | Monorepo, six packages | One package with folders | Each parallel agent owns one package, so edits cannot collide; the report and compare code run without Lua or a browser | Medium. Collapsing is mechanical but touches every import |
| 3 | Language and module format | TypeScript 7, ESM, imports with `.ts` extensions, no build step | Compiled output in `dist`, CommonJS | Node 26 runs TypeScript directly, so there is nothing to keep rebuilt. The cost is that publishing to npm later needs a build added | Low now, required before a public release |
| 4 | Compiler strictness | `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax` | `strict` only | Catches undefined-index bugs in the solver and parser | Low |
| 5 | Test runner | vitest 5 | node:test, jest | Runs TypeScript and ESM with no config | Low |
| 6 | Git layout | SHA-256 repository, stacked wave branches, one commit per unit | One branch per unit, trunk-based | Fewer branches to review, with each unit still isolated as a commit | Low |

### Structure

| # | Decision | Chosen | Alternatives | Why | Cost to change |
|---|---|---|---|---|---|
| 7 | Shared contracts package | One `contracts` package holding every cross-package type | Types defined where they are produced | Lets agents build against a fixed interface before the other side exists. This is why wave 1 ran six agents at once | Medium. It is imported everywhere |
| 8 | Schema library | zod schemas, with types derived from them | Plain TypeScript interfaces; JSON Schema | The layout report and recordings cross process and file boundaries, so they are validated at runtime. One definition gives both the type and the validator | Medium. It is a runtime dependency of the published tool |
| 9 | Frame snapshot as the boundary | A flat, serialisable node list with solved rectangles | Painter and report read live engine objects | The same data feeds the painter, the report, and the truth check, and can be saved as a test fixture | High. Three consumers depend on its shape |
| 10 | Coordinates | Screen UI units, bottom-left origin, as `GetRect` reports | CSS top-left pixels | Matches what the recorder measures in game, so comparison needs no conversion | Medium |

### Engine

| # | Decision | Chosen | Alternatives | Why | Cost to change |
|---|---|---|---|---|---|
| 11 | Lua runtime | `wasmoon-lua5.1`, used through its raw C API | fengari (Lua 5.3 in JavaScript); compiling Lua 5.1 ourselves | It is real Lua 5.1, so `setfenv`, `unpack`, and error messages match the client. Its high-level wrapper was skipped because it converts values and is not fully synchronous | Medium. It sits behind the `LuaRuntime` interface |
| 12 | Layout | The engine solves anchors; CSS only paints the result | Translate anchors to CSS and let the browser lay out | The report needs the same numbers the painter uses, and WoW's rules (opposing anchors, cross-scale anchoring) do not map onto CSS | High. This is the core |
| 13 | Frame API shape | TypeScript methods named exactly as the WoW API, taking unvalidated values and throwing client-style errors | An idiomatic TypeScript API with a translation layer | The Lua binding maps each call onto one method with no adapter | Medium |
| 14 | Where the engine runs | Always in a browser page; the command drives headless Chromium through Playwright | Run the engine in Node and measure text with a font library | One code path, and text is measured with the same font engine the human sees. The cost is that the agent command needs a browser installed (about 150 MB) and takes about a second longer to start | High, and it is the decision I am least sure of. See below |
| 15 | Painting | DOM elements, one per node | Canvas | The inspector can map an element back to its frame, and text rendering comes free | Medium |
| 16 | Page server | Vite in middleware mode | A prebuilt static bundle | No build to keep fresh during development. Chosen by the renderer agent | Low |
| 17 | Lua environment | WoW's Lua-level globals added; `io`, `require`, file loading removed | Stock Lua 5.1 | Addons call `strsplit`, `wipe`, `hooksecurefunc` at load time | Low |

### Product behaviour set during implementation

| # | Decision | Chosen | Alternatives | Why | Cost to change |
|---|---|---|---|---|---|
| 18 | What counts as an overlap | Pairs among text-bearing font strings and mouse-enabled frames, excluding a frame and its own descendants | Every intersecting pair | Backgrounds and borders overlap their contents by design. Reporting all of them would bury real collisions | Low |
| 19 | Story and fake locations | `stories/<name>.story.lua` and `stories/fakes/*.lua` beside the addon | A config file listing stories | No configuration to write | Low |
| 20 | Default screen and tolerance | 1365.33 by 768 UI units; 0.5 unit tolerance in the truth check | Configurable per story | 768 is the client's UI height at default scale. The tolerance is a guess | Low |
| 21 | Recording transport | SavedVariables file | Chat log, screenshot parsing | It is the only file an addon can write | Low |
| 22 | Client data source | Read the install's game archives | The client's console export commands | The export works only at the login screen and is unconfirmed on current clients. The install has no font files outside the archives | Medium |
| 23 | Archive reader | `@jamiephan/casclib` 1.0.0, pinned exactly, used only by the `extract` package | `@rhyster/wow-casc-dbc` (pure JavaScript); our own binding to CascLib | It reads the local install with no network and ships prebuilt binaries for three operating systems. The bundled CascLib source is byte-identical to upstream at the pinned commit, and the release carries build provenance from the repository's CI. The wrapper has one maintainer and is 10 months old, so it stays out of the preview path and pnpm's release-age and build-script checks stay on with no exception for it | Low |
| 24 | Texture decoder | Our own BLP2 decoder in the `extract` package | `@wowserhq/format` | That package has had no release since February 2024, and we used one function of it. The format is a fixed header plus palette, BGRA or DXT1/3/5 data. Output matched the package within 1 per channel on 4,105 interface textures | Low |

### Not decided

- **Licence.** The tool is meant to be public and has none yet.
- **Source for the client's API name list.** Blizzard's own documentation files from the extraction, or the per-client tables published by the wowless project (MIT).

## Where a second opinion matters most

1. **Decision 14, engine in the browser.** Running the engine in Node would make the agent command faster and remove the Chromium dependency. It would also mean measuring text with a font library whose results could differ from what the browser view shows. If agents are the main users, Node-first may be the better trade.
2. **Decision 8, zod.** It is convenient, and it is a runtime dependency in every package. Plain types with validation only at the two file boundaries would be lighter.
3. **Decision 3, no build step.** It keeps development simple and postpones the question of how the tool is installed by other people.
4. **Decision 2, six packages.** The split served parallel development. A public tool may be easier to install and version as one package.

## Known gaps in what is built

- The anchor solver rests on eleven client rules its author was unsure of, such as whether a frame with one anchor and no size has a zero-size rectangle or none. Only the recorder addon, run in the game, can settle them.
- The recorder addon parses as valid Lua 5.1 and has never run in the game.
- Frame nodes do not yet carry the font path, so the painter draws all text in one font stack while the engine measures with the font each string asked for.
