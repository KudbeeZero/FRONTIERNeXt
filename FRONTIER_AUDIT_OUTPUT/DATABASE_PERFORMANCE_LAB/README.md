# Database Performance Lab (Kilo, 2026-12-23) — research record

Kilo wrote this lab. It is research, not application code, and nothing in the game imports it.
The files are kept exactly as Kilo wrote them. A copy is also on `origin/preserve/database-lab-1feb5b7`.

## How far to trust each part

| Part | Status | Notes |
|---|---|---|
| `settlement-harness.js`, `settlement-boundaries.js` | MEASURED, exact | Lazy settlement matches the per-tick reference exactly: 100,007 comparisons with BigInt micro-units. |
| `delta-sync.js` | MEASURED | Revision-based delta sync model, all checks PASS. This is a model, not the production StateFeed. |
| `indexed-lookup-bench.js`, `fair-benchmark.js` | MEASURED (in-memory JS) | These are not PostgreSQL timings. In `fair-benchmark-results.csv` the cache rows show `-21000` in the entries column; the values are written into the wrong columns. |
| `empirical-benchmark.js` | MEASURED (in-memory JS), weak | Model A returns a reference to arrays already in memory, so its near-zero time measures nothing. Use `fair-benchmark` instead. |
| `benchmark-harness.js`, `PERFORMANCE_BENCHMARKS.csv`, `QUERY_OPTIMIZATION_MATRIX.csv` | MODELED | These are assumptions, not measurements. |
| `pg-adapter/` | Not run | Needs a disposable local Postgres. `pg-safety-check.js` refuses hosted and non-`frontier_test_*` databases. |
| Audit `.md` files | Findings as of 2026-12-23 | Line references in `server/storage/db.ts` predate later merges, so check them against current `main`. The `UNIQUE(parent_plot_id, sub_index)` and read-path `resolveBattles` findings still need confirming on current code before anyone acts on them. |

There were no hosted database reads or writes, no blockchain calls, and no changes to application source.

Related: [`docs/audits/fix-duplicate-asa-plot-mint-final-review.md`](../../docs/audits/fix-duplicate-asa-plot-mint-final-review.md) is Kilo's clearance package for PR #302 (financial). It clears nothing by itself, and #302 stays held until an independent reviewer, `/mainnet-gate`, `algo-auditor` and the owner have each approved it.
