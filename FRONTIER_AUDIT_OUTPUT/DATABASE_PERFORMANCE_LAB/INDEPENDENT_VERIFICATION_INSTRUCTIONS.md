# INDEPENDENT VERIFICATION INSTRUCTIONS — FRONTIER DATABASE_PERFORMANCE_LAB

## Reproduce from clean directory
All work is isolated under FRONTIER_AUDIT_OUTPUT/DATABASE_PERFORMANCE_LAB/. No application source changes, no Neon writes, no blockchain.

### 1. Accounting/settlement verification
```
node settlement-harness.js
```
Expected: EXACT parity (reference vs lazy), exit code 0.

### 2. Benchmark data
```
node benchmark-harness.js
```
Generates QUERY_OPTIMIZATION_MATRIX.csv and PERFORMANCE_BENCHMARKS.csv (model estimates).

### 3. Integrity / fault injection
Run the V3 ledger-engine fault-injection suite (TOKENOMICS_V3/fault-injection.test.js). Corrupted cases must fail with nonzero exit; controls pass.

### 4. Dashboard
Open dashboard.html in a browser. Load CSVs via http server:
```
npx serve FRONTIER_AUDIT_OUTPUT/DATABASE_PERFORMANCE_LAB
```
(Only if needed; static files.)

### 5. Database audit (read-only)
Inspect server/db.ts, server/storage/db.ts (getGameState ~472, getSlimGameState ~556, getSubParcels ~2468), server/db-schema.ts (sub_parcels ~subParcels), server/stateFeed.ts, server/wsServer.ts. No writes.

## Source hashes (record SHA-256 before running)
```
sha256sum server/db.ts server/storage/db.ts server/db-schema.ts server/stateFeed.ts server/wsServer.ts
```

## Ruleset version
v3-database-lab-2026-12-23

## Exact commands (Windows PowerShell)
```
cd FRONTIER_AUDIT_OUTPUT/DATABASE_PERFORMANCE_LAB
node settlement-harness.js
node benchmark-harness.js
```

## Limitations
- Benchmark figures are MODEL ESTIMATES, not production measurements.
- No Neon database writes; no real benchmarks without disposable fixtures.
- Failure recovery procedures are documented but not executed here.
