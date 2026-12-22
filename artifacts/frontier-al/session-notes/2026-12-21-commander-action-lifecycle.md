# 2026-12-21 — Commander action lifecycle and camera timing (PR #312, Phase 3B)

## Problem
"Show on Globe" in the Tactical Terminal appeared to do nothing in a browser. The camera never descended to the plot.

## Root causes (measured, not assumed)
1. **The button was disabled, so the click never reached the camera.** `busy = acting || ask.isPending` disabled every action button while *any* question was in flight. A temporary trace showed zero events after the click (no terminal action, no fly request). Probing the DOM showed `focusDisabled=true` for the whole time a question was pending. Navigation is read-only and does not depend on a pending question.
2. **Flight time depended on frame rate.** The controller added `min(delta, 0.1)` per frame, so a 1.8 s flight took 18 frames. At the 1.33 fps of the headless software-GL browser that is about 22 s. Timed by the clock, the same flight arrives in about 2.5 s at about 1 fps (three frames), and in one frame under reduced motion (6 ms).
3. **A stalled question had no bound.** `post` had no timeout or abort path, so one stalled request held `ask.isPending` (and the buttons) indefinitely.

## Changes
- `commander/actionDisabled.ts`: only the five read-only kinds (`focus`, `open_base`, `view_defenses`, `review_resources`, `plan_attack`, which only opens the planner) ignore a pending question. Every other action, including `set_focus` and the state-changing ones, waits for it; an unknown kind is treated as state-changing. Every action waits for a running action, and a question waits for a question.
- `lib/commanderAsk.ts`: `requestCommanderAnswer` aborts after `COMMANDER_ASK_TIMEOUT_MS` (30 s), racing the request against the abort so a request that ignores its signal still times out. On a timeout the terminal shows: "The Commander took too long to answer. Your question may still have been received: check the log before asking again." The timeout alert stays until the next question: earlier attempts to hide it automatically once a late answer arrived could hide it for a question that was never stored (repeated quick-button texts are indistinguishable), so the alert instead tells the player to check the log. Late refreshes run 8 s and 30 s after a timeout and are not cancelled.
- `lib/globe/flight.ts`: `advanceFlight(clock, nowMs)`, a stepping clock. The controller reads `performance.now()`; the clock starts on the first rendered frame, and one frame adds at most `MAX_FRAME_ADVANCE_S` (1 s), so a stall or a hidden tab cannot teleport the camera. Flight time is the same at 60 fps and at 1.33 fps (tested).
- The history is refetched whenever an ask settles, and again 8 s and 30 s after a timeout (`refreshAfterTimeout`): a timed-out ask may still have been stored by the server. The timeout is a distinct `CommanderAskTimeout` error whose message says the question may still have been received; other errors show only their own text. There is no server-side idempotency key, so a resend after a timeout can still create a second question.
- The monitor helper (`wait-for-op.mjs`) was moved out of this PR into its own tooling PR (one concern per PR); see below.

## Evidence
- Failing-first: `actionDisabled.test.ts` (7 tests), `commanderAsk.test.ts` (9: request 5, timeout and late refresh 3, cancel 1; the stall test failed until the abort race was added), `flight.test.ts` (5 clock tests; 12 in the file).
- Browser (headless Chromium, software WebGL, dev-mode build, wallet-free session):
  - Normal motion: button enabled at every probe; trace chain terminal action → show-on-map → fly request → controller received plot 1211 (59.443195, −117.54646) → flight 8 → 5 → 3 → arrived. Screenshots: `cam-normal-0-before.png` (whole globe), `cam-normal-3-25s.png` (plot 1211 centred, ring and info card).
  - Reduced motion: arrived in one frame; `cam-reduce-1-300ms.png` already on the plot.
  - Wallet requests: none. Page errors: none.
- The temporary trace (`cameraTrace`) was removed before the commit; no references remain.

## Known limits
- In the software-GL browser the ask request sometimes exceeded 20 s because the main thread was starved at about 1 fps, so the first 20 s timeout fired there once. The bound is now 30 s. The server answers in 1–2 s. Real GPU browsers are not expected to hit it; the alert and retry path is the designed behavior. Not measured on a GPU browser.
- A stall or hidden tab during a flight advances it by at most one second (about half the flight) in one frame. Below 1 fps the flight is slower than 1.8 s.
- Reduced motion covers territory flights only. Stream-mode hotspot moves and idle auto-rotation still animate (pre-existing, not changed here).
- Scope: this PR carries two owner-directed Phase 3B pieces (reduced-motion territory flight, and the Commander action lifecycle that made Show on Globe work), each with its own note.
- Follow-up (pre-existing): `send` checks only `ask.isPending`, so a question can be sent from the quick buttons or input while a state-changing action runs, and set_focus's follow-up `send("next")` runs from a stale closure and can overlap another pending question.
- Not done in this PR: return to previous viewpoint, tactical indicator, mobile camera behavior, Review Resources in the browser (`review_resources` opens the first territory's base when no plot is given).
- Production build omits the wallet-free entry (`VITE_DEV_MODE` is a build-time flag); browser checks need `VITE_DEV_MODE=true corepack pnpm run build`.
