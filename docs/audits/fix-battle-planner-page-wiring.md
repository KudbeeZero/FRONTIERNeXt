# Audit — Battle Planner page: origin/target wiring fix

**Verdict: PASS** (self-audit, non-funds client unit)

## Claims vs evidence
| Claim | Evidence | Status |
|---|---|---|
| Old page sent the ORIGIN parcel as the attack target (`selectedParcel = find(sourceParcelId)`; `targetParcelId: selectedParcel.id`) | pre-change `client/src/pages/battle-planner.tsx` (git diff) | ✅ verified by reading |
| Page keeps separate `targetParcelId` state; attack uses target, `sourceParcelId` is origin | `pages/battle-planner.tsx` `selectedParcel` memo + `buildAttackPayload` call | ✅ |
| Owned parcels never resolve as a target | `lib/plannerPageState.ts` `resolveTarget`; test "never resolves to a parcel the player owns" | ✅ test-backed |
| Draft hydrates once; stale/unowned drafts fall back safely | `resolveInitialSource`, `hydrated` ref; 3 tests | ✅ helpers test-backed; ⚠️ hook wiring untested (no DOM harness) |
| Payload shape unchanged | `buildAttackPayload` test | ✅ |

## Tests
- New `client/src/lib/plannerPageState.test.ts`: failed first (module missing), now 7/7.
- `check` exit 0; `test:server` 719 passed | 26 skipped; `test` 2 files / 17 tests passed.

## Scope-creep check
Files: `pages/battle-planner.tsx`, `lib/plannerPageState.ts`, its test, this audit, session note, `docs/HANDOFF.md`. No globe/combat/server/chain code. `precheck` churn in `generated.ts`/`testTotals.json` reverted.

## Untested
- React wiring (hydration effect, onSelectTarget); no browser/visual run.

## Security
No funds/ASA/auth lines. Server attack validation unchanged and not re-verified.

## NOT verified
- **Process gap:** `client/tests/*.spec.ts(x)` match neither vitest config, so CI never runs them (incl. all existing planner specs). Ad hoc run: 2 logic specs pass (51 tests); 2 component specs fail to load under my scratch config (`@assets` alias), identically on baseline. Flagged in baton NEXT.
- CI on PR head: see PR checks.
