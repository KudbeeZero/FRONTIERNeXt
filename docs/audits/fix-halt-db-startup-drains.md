# Audit — HALT_DB also guards the queue workers' startup drains

**Verdict: PASS for the code; MERGE BLOCKED pending independent review** (touches `server/services/chain/`, the ASA/funds lane: PR_RULES §6).

## Claims vs evidence
| Claim | Evidence | Status |
|---|---|---|
| Startup drains ran without the HALT_DB check; only the interval ticks were guarded | pre-change `mintRetryQueue.ts` startup drain call vs interval guard; `transferQueue.ts` same; Upstash Box run with `HALT_DB=true` logged `ECONNREFUSED` from `[mintRetryQueue] Failed to query pending retries` | ✅ verified (mint queue observed at runtime; transfer queue by code reading, runtime not separately confirmed) |
| Guard added inside both drain functions, so every caller is covered | `mintRetryQueue.ts` `drainPlotMintRetries`, `transferQueue.ts` `drainAscendTransfers`: `if (isDbHalted()) return;` (+2 lines each) | ✅ |
| Halted drains no longer call `db.select` | `server/services/chain/haltGuard.spec.ts`: 2 tests failed before the guard, pass after | ✅ test-backed |
| Guard is not a blanket no-op | same spec, control test with `HALT_DB=false` (both drains query) | ✅ |
| No behaviour change when not halted | existing `mintRetryQueue.spec.ts` / `transferQueue.spec.ts` unchanged and passing | ✅ |

## Tests (local, base `7b426cd`)
- `verify:quick`: PASS (lockfile, changed-file validation, secret scan, typecheck, related client+server tests).
- `test:server`: 1336 passed | 179 skipped. `test`: 782 passed.
- NOT run: `verify:full` (database suite, build, migrations, audit), manual GitHub CI.

## Scope-creep check
Files: the two queue files (2 added lines each), `haltGuard.spec.ts`, this audit, session note, baton. No transfer logic, amounts, ASA ids, or destinations changed.

## Security
Funds lane touched by path only. The change is strictly "do less" (early return when `HALT_DB==='true'`). Failure mode: a halted node leaves queued mints/transfers pending until un-halted — the same as the existing interval behaviour.

## NOT verified
- Independent review (PR_RULES §6) and `algo-auditor`: **not done**; `/mainnet-gate` not run (this is not a mainnet-readiness change).
- Not verified against a real Postgres or a deployed Fly instance.
- Remaining gap, out of scope: `DATABASE_URL` is still required at boot even when halted (`db.ts` throws if unset).
