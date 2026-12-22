# 2026-12-21 — Commander action lifecycle and camera timing (PR #312, Phase 3B)

## Problem
"Show on Globe" in the Tactical Terminal appeared to do nothing in a browser. The camera never descended to the plot.

## Root causes (measured, not assumed)
1. **The button was disabled, so the click never reached the camera.** `busy = acting || ask.isPending` disabled every action button while *any* question was in flight. A temporary trace showed zero events after the click (no terminal action, no fly request). Probing the DOM showed `focusDisabled=true` for the whole time a question was pending. Navigation is read-only and does not depend on a pending question.
2. **Flight time depended on frame rate.** The controller added `min(delta, 0.1)` per frame, so a 1.8 s flight took 18 frames. At the 1.33 fps of the headless software-GL browser that is about 22 s. Timed by the clock, the same flight arrives in about 2.5 s at about 1 fps (three frames), and in one frame under reduced motion (6 ms).
3. **A stalled question had no bound.** `post` had no timeout or abort path, so one stalled request held `ask.isPending` (and the buttons) indefinitely.

## Changes
- `commander/actionDisabled.ts`: a navigation action waits only for another running action; a question waits for another question. Duplicate questions stay blocked.
- `lib/commanderAsk.ts`: `requestCommanderAnswer` aborts after `COMMANDER_ASK_TIMEOUT_MS` (20 s), racing the request against the abort so a request that ignores its signal still times out. The terminal shows an alert ("Send your question again.") on failure. `apiRequest` accepts an optional abort signal.
- `lib/globe/flight.ts`: `flightElapsedSeconds(offset, startedAtMs, nowMs)`; the controller reads `performance.now()`.
- `.claude/skills/frontier-director/wait-for-op.mjs` and SKILL.md: one waiter per operation, enforced (duplicate exits 3). Self-test and a two-process duplicate check pass.

## Evidence
- Failing-first: `actionDisabled.test.ts` (4), `commanderAsk.test.ts` (5; the stall test failed until the abort race was added), `flight.test.ts` (+3 clock tests).
- Browser (headless Chromium, software WebGL, dev-mode build, wallet-free session):
  - Normal motion: button enabled at every probe; trace chain terminal action → show-on-map → fly request → controller received plot 1211 (59.443195, −117.54646) → flight 8 → 5 → 3 → arrived. Screenshots: `cam-normal-0-before.png` (whole globe), `cam-normal-3-25s.png` (plot 1211 centred, ring and info card).
  - Reduced motion: arrived in one frame; `cam-reduce-1-300ms.png` already on the plot.
  - Wallet requests: none. Page errors: none.
- The temporary trace (`cameraTrace`) was removed before the commit; no references remain.

## Known limits
- In the software-GL browser the ask request sometimes exceeds 20 s (main thread starved at about 1 fps), so the new timeout fired once there. The server answers in 1–2 s. Real GPU browsers are not expected to hit it; the alert and retry path is the designed behavior. Not measured on a GPU browser.
- Clock timing means a long main-thread stall (or a hidden tab) completes the flight on the next frame instead of replaying it.
- Not done in this PR: return to previous viewpoint, tactical indicator, mobile camera behavior, Review Resources in the browser (`review_resources` opens the first territory's base when no plot is given).
- Production build omits the wallet-free entry (`VITE_DEV_MODE` is a build-time flag); browser checks need `VITE_DEV_MODE=true corepack pnpm run build`.
