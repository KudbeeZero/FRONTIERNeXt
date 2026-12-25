# A clear message when the browser has no WebGL (2026-12-25)

## Problem
Gameplay audit C2 (QA on this PC with WebGL disabled; reproduced in a cloud box with no GPU):
`/game` showed "Something went wrong / Error creating WebGL context. / RELOAD". Reloading cannot fix
a missing WebGL context, and nothing told the player what would.

## Change
`client/src/components/ErrorBoundary.tsx`: `isWebGLUnavailable(message)` recognises the WebGL
creation failures (create / not supported / could not / unavailable / disabled). For those the
fallback is titled "Your browser cannot show the 3D map" and says to turn on hardware acceleration
(with the Chrome setting), restart, then update the driver or try another browser. The original
message and the Reload button stay. A lost context ("context lost") is not matched: a reload can
recover it. Every other error keeps the old fallback.

## Evidence
- Failing first: `client/src/components/ErrorBoundary.test.tsx` 2 of 3 failed on `main`; after, 4/4
  (one test added for the lost-context case).
- Mutant: `isWebGLUnavailable` always false: 2 tests fail.
- Typecheck clean.

## Limits
No non-3D fallback (the game still needs WebGL); this only explains the failure. Browser acceptance:
Kilo's `accept-C2.cjs` (WebGL disabled) on a build of this branch.
