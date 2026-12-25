# First-entry order: the Commander ceremony waits for the intro and the faction picker (2026-12-25)

## Problem
Gameplay audit C1 (QA browser runs on the local stack; reproduced in a cloud box): on a first visit, real
mouse clicks on the faction cards did nothing and SELECT FACTION stayed disabled. Clicking "Later" cleared it.

Cause: GameLayout opened the Personal Commander ceremony 2.5 s after arrival with no regard for the page-level
overlays. The ceremony is a modal dialog, which blocks pointer events outside itself, and its layer (z-50) sits
below the faction picker (zIndex 200). A new player saw the picker but every click was swallowed. The intro
cinematic (zIndex 300) also covers the picker while it plays.

## Change
- `client/src/lib/firstEntry.ts` (new): the intro and the picker register while visible
  (`setFirstEntryOverlay`), a window event fires on each change, and `ceremonyMayAutoOpen` holds the opening
  rule (the old conditions plus "no first-entry overlay showing").
- `IntroCinematic.tsx`, `FactionSelectGate.tsx`: register their visibility.
- `GameLayout.tsx`: the automatic opening goes through `ceremonyMayAutoOpen`, re-checks when the 2.5 s timer
  fires, and re-arms when an overlay closes. A player's explicit "Name your Commander" request is unchanged.

## Evidence
- Failing first: `client/src/lib/firstEntry.test.ts` wiring tests 2 of 7 failed before the wiring; after, 7/7.
- Mutant (GameLayout passes `firstEntryOverlayOpen: false`): 1 test fails.
- Related client tests (lib + components/game): 48 files, 247 tests pass. Typecheck clean.

## Limits
Picker visuals, ceremony content and intro content are unchanged. The selection logic itself was already
correct (a DOM-level click selected a card; the button then reads "Enter the Frontier").
