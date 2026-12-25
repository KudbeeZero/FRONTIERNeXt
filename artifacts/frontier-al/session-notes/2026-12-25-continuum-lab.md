# 2026-12-25: Continuum Lab (local research page, off by default)

- **What:** a read-only page, `/lab/continuum`, that compares Frontier's real `settle()` with recorded runs of an external engine,
  field by field, with exact decimals and no tolerance. Synthetic bases only. No database, chain, wallet or game state.
- **Gate:** `CONTINUUM_LOCAL_LAB=true`, `APP_ENV=local`, not production, loopback. Otherwise 404.
- **Contract:** `continuum-lab/2`. Float64 references are written exactly and residuals are never rounded.
- **Results (app `36ecd5b`, engine `9489718`):** 12 experiments, 6 exact matches (two boundary runs on reachable bases, 7 d, 7 d with a
  boundary, 30 d, and one weak saturated run) and 6 mismatches, all in Frontier's float64. See `docs/continuum-lab/V1_V2_COMPARISON.md`.
- **Later the same day (app `a570667`):** 13 experiments, 7 exact matches and 6 float64 mismatches. The contract now refuses diffs that do
  not describe the two states and results not settled to the target. Recorded runs are served only against a pinned manifest.
  The owner approved keeping `continuum-lab/2`; see "Compatibility exception" in `docs/continuum-lab/CONTRACT_HANDOFF.md`.
- **Open:** partial reward across a boundary, several constructions in one window, sub-hour instants, and whether 26 ulp in reward
  progress can ever cost a player a roll.

## Later the same day: the dev proxy repeats the "this machine only" check

An independent review of the PR's CodeQL alerts found a gap outside them. The Vite dev server listens on the network, and its lab proxy connects
from this machine with a rewritten Host. With `CONTINUUM_LAB_API` set to a local lab API, another device on the network could read the
recordings (read-only). Reproduced over this machine's network address (200), then fixed with `server/continuumLab/labProxy.ts` (404).
Two of the three tests in `labProxy.spec.ts` failed before the fix.
