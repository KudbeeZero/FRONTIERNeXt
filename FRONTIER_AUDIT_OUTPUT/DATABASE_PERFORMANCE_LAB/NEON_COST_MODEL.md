# NEON COST MODEL — FRONTIER DATABASE_PERFORMANCE_LAB (corrected)

## Cost categories — NEVER substitute one for another

### 1. Theoretical cost estimates
Planning/order-of-magnitude only. Assumptions: Neon compute ~$0.10-0.20/vCPU-hour, storage ~$0.115/GB-month (model, HYPOTHETICAL). Not quotes.

### 2. Measured JavaScript performance
From empirical-benchmark.js: actual elapsedMs, throughput, heapDeltaMB, CPU (user/system ms) for in-memory query-logic models. These are JS measurements, NOT Neon/Postgres. See empirical-benchmark-results.csv.

### 3. Measured PostgreSQL performance
Requires pg-adapter/explain-analyze.sh against a DISPOSABLE/rehearsal Postgres (not Neon). Not run in this lab (no DB connection). When run: p50/p95/p99 from EXPLAIN ANALYZE BUFFERS actual samples.

### 4. Simulated network latency
Not measured in this lab. If simulated, clearly labeled as simulation.

### 5. Actual hosted Neon performance
Not measured (no connection to Neon). Requires real Neon account data.

## Baseline drivers
- Pool max=10 (server/db.ts:43), idleTimeout 30s, keepAlive. Connection churn mitigated.
- Query volume from getGameState/Slim + WS 1.5s flush.

## Storage estimate (model)
21000 parcels + 189000 subplots + players/battles/events. ~200 bytes/row. 100k players ≈ 410k rows ≈ 82MB baseline. Grows with events/battles. Within Neon small tiers at low scale; grows.

## Monitoring
Track getPoolStats (db.ts), slowQueryCount, connectCount. Alert on compute-hours anomaly vs model.

## Limitations
No Neon writes/reads. No actual hosted Neon measurement. Cost figures are estimates unless explicitly labeled MEASURED from a disposable Postgres.
