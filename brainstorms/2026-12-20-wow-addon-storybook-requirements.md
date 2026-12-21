---
date: 2026-12-20
topic: wow-addon-storybook
title: WoW addon preview tool requirements
---

# WoW addon preview tool

## Summary

An open-source tool that loads a WoW Forever addon outside the game and runs a story script to put it in a chosen state. One command gives an agent a screenshot and a layout report. A browser view gives a human live reload, working interaction, and a frame inspector. A companion addon records real frame positions in game so the preview's layout can be checked against the client.

---

## Problem Frame

Agents writing addon UI work blind. They copy layout ideas from other addons and cannot see what their own code draws. The only feedback path is a human copying files into the game install, reloading the client, taking a screenshot, and pasting it back. Every layout bug costs one full trip through that loop.

The bugs that survive until the game is running are layout bugs: labels overlapping their neighbours, controls anchored to the wrong frame, a window left half-built because a setter received nil and aborted construction. None of them need the game's data or art to detect. They need the frame system's layout rules and the addon's own code running.

---

## Key Decisions

- **Layout accuracy over visual accuracy.** Anchors, sizes, and overlaps must match the game. Fonts and pixel-level rendering may differ. This is the fidelity bar every other requirement is measured against.
- **Strict errors over auto-stubs.** A call the preview does not implement raises a Lua error, as a missing API does in game. Fewer addons render on first try, and nothing fails quietly.
- **A story is the whole addon plus a setup script.** WoW addons build UI imperatively at load time, so there is no component to mount alone. The tool loads the addon as the game does, then a story script drives it into a state.
- **Agent command before browser polish.** The command returning a screenshot and layout report is the first slice built. It changes the agent workflow before any browser UI exists.
- **Client data comes from the user's install.** Blizzard templates, art, and API names are extracted locally and never stored in the repository. This keeps the project publishable and makes patch updates a re-run of one command.
- **Fidelity is measured, not asserted.** Recordings of real in-game frame positions are the reference the preview is compared against.

---

## Actors

- A1. Addon author: writes addons and stories, reviews UI in the browser, records in-game layouts.
- A2. Coding agent: edits addon code, runs the preview command, reads the screenshot and report, writes addon-specific fakes.
- A3. Preview tool: loads addons, runs stories, renders, reports.
- A4. Companion addon: runs inside the real client and records frame layout for a story.

---

## Requirements

**Addon loading and stories**

- R1. The tool loads an addon the way the client does: files in TOC order, followed by the load and login events.
- R2. A story is a Lua script, stored beside the addon, that runs after load and puts the addon in one state.
- R3. A story can seed saved variables, run slash commands, call addon functions, and fire game events.
- R4. Addons built from plain `CreateFrame` calls and from Blizzard's stock templates both render.

**Fidelity**

- R5. Frame positions, sizes, anchoring, and overlap in the preview match the WoW Forever client.
- R6. Fonts and textures are approximate. Exact glyph rendering and pixel offsets are not required.
- R7. A Lua error during construction leaves the frame in the same half-built state the game would.

**API coverage and fakes**

- R8. A call to an API the preview does not implement raises a Lua error. No call is stubbed silently.
- R9. The tool ships fakes for commonly used game APIs.
- R10. An addon can carry its own fakes beside its stories, and an agent can write them from the error report.

**Agent command**

- R11. One command takes an addon and a story and returns a screenshot and a layout report, with no browser window and no game running.
- R12. The layout report lists the frame tree with each frame's computed position and size.
- R13. The layout report lists overlapping and clipped regions.
- R14. The layout report lists every Lua error raised, with the call and source line.

**Browser view**

- R15. Saving an addon file or story file re-runs the story in the browser.
- R16. Click, hover, drag, text entry, and scrolling run the addon's own script handlers.
- R17. Selecting a frame shows its name, anchors, size, and parent chain.
- R18. Lua errors appear in an error panel alongside the preview.

**In-game truth check**

- R19. A companion addon records the real position and size of every frame for a story inside the game client.
- R20. The tool compares a recording to its own layout for the same story and reports each difference.
- R21. Recordings can be committed and shared so they act as regression checks for a client build.

**Client data and distribution**

- R22. One command extracts templates, art, and the client's API names from the user's local game install.
- R23. Re-running that command after a game patch brings the preview up to date with the new build.
- R24. The repository contains no Blizzard-owned files.
- R25. Another addon author on WoW Forever can install the tool and render their own addon by following the documentation.

---

## Key Flows

- F1. Agent preview loop
  - **Trigger:** A2 edits addon code or a story.
  - **Actors:** A2, A3
  - **Steps:** A2 runs the preview command for a story. A3 loads the addon, runs the story, and returns the screenshot and report. A2 reads overlaps and errors, edits, and runs again.
  - **Outcome:** A2 fixes layout defects without the game or a human screenshot.
  - **Covered by:** R1, R2, R11, R12, R13, R14

- F2. Missing API on first run
  - **Trigger:** An addon calls an API that has no shipped fake.
  - **Actors:** A2, A3
  - **Steps:** A3 raises the error and names the call in the report. A2 writes a fake beside the addon's stories. A2 runs the command again.
  - **Outcome:** The addon loads with fakes that are visible in the addon's own files.
  - **Covered by:** R8, R9, R10, R14

- F3. Human prototyping
  - **Trigger:** A1 opens a story in the browser.
  - **Actors:** A1, A3
  - **Steps:** A1 edits a file and saves. The view re-runs the story. A1 clicks through the UI and inspects frames.
  - **Outcome:** A1 iterates without copying files to the install or reloading the game.
  - **Covered by:** R15, R16, R17, R18

- F4. Truth check
  - **Trigger:** A1 wants to know whether the preview matches the game for a story.
  - **Actors:** A1, A3, A4
  - **Steps:** A1 runs the story in the game with A4 installed. A4 records the frame layout. A1 hands the recording to A3. A3 reports the differences.
  - **Outcome:** Layout drift between preview and game is a list of named frames with numbers.
  - **Covered by:** R19, R20, R21

- F5. Setup and patch update
  - **Trigger:** First install, or a game patch.
  - **Actors:** A1, A3
  - **Steps:** A1 runs the extraction command against the game install. A3 rebuilds its client data.
  - **Outcome:** The preview matches the installed client build.
  - **Covered by:** R22, R23, R24

---

## Acceptance Examples

- AE1. **Covers R7, R14.** Given a story whose addon passes nil to `SetHeight` partway through building a window, when the preview command runs, then the screenshot shows the window built up to that call and the report names the call and line.
- AE2. **Covers R8, R10.** Given an addon that calls `C_Item.GetItemInfo` and no fake exists, when the story runs, then the report shows a Lua error naming that call. When a fake is added beside the stories, the next run gets past it.
- AE3. **Covers R5, R13.** Given two labels that overlap in game because one has no explicit width, when the preview command runs, then the report lists the two frames as overlapping.
- AE4. **Covers R20.** Given a recording in which a button sits 12 units right of where the preview places it, when the comparison runs, then the report names that button and the 12-unit difference.
- AE5. **Covers R4.** Given a window that uses a stock Blizzard button template, when the story runs after extraction, then the button renders with the template's structure and size.

---

## Success Criteria

- The author's own WoW Forever addons render through the agent command with only shipped fakes and addon-local fakes.
- An agent finds and fixes an overlap or anchoring defect using only the command's output.
- For stories with recordings, the comparison reports no layout differences beyond an agreed tolerance.
- A second addon author on WoW Forever gets a first preview from the documentation alone.

---

## Scope Boundaries

**Deferred for later**

- Story browser: a sidebar of addons and stories with shareable links. It follows the first public release.
- Addons that reskin or attach to Blizzard's own frames, such as unit frames, bags, tooltips, and action bars.
- Displays driven by live game data, such as meters, aura trackers, and nameplates. Expected to arrive through plugins and mocks.
- Clients other than WoW Forever.
- Flagging calls to APIs that do not exist on the client, as distinct from calls the preview has not implemented.

**Outside this product's identity**

- A game emulator. The tool imitates the frame system and runs addon Lua. It does not simulate combat, the world, or the server.
- A pixel-accurate renderer.
- A distribution channel for Blizzard assets.

---

## Dependencies / Assumptions

- Every user has a local WoW Forever install. Without one the tool has no templates or art to render.
- Unverified: the install exposes Blizzard's template definitions, art, and API names in a form a command can extract. R22 and R23 depend on this.
- Unverified: an addon can export a full frame-layout recording from the client through saved variables. R19 depends on this.
- WoW Forever is a Mainline/Midnight-family client, interface 16001, running Lua 5.1. Its addons use plain `CreateFrame` and do not bundle Ace3. This comes from the author's local agent notes and was not re-checked here.
- The repository was empty when these requirements were written. Nothing constrains the stack.

---

## Outstanding Questions

**Resolve Before Planning**

None.

**Deferred to Planning**

- Can templates, art, and API names be extracted from the install, and with what tooling?
- What can the companion addon export, and how does a recording leave the game?
- What layout tolerance counts as a match in the truth check?
- Which APIs get shipped fakes in the first release? The author's own addons are the starting list.
- How does a story expose more than one state without duplicating its setup?
