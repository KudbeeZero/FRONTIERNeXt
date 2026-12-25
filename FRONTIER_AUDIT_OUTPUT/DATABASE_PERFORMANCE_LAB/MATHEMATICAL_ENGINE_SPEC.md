# MATHEMATICAL ENGINE SPEC — FRONTIER DATABASE_PERFORMANCE_LAB (corrected)

## Objective
Isolated simulation of time-based settlement. Exact accounting parity vs per-step reference. Integer micro-units with explicit rounding and remainder handling.

## Corrected lazy piecewise algorithm
The previous `simulateLazyPiecewise` ignored elapsed ticks. Fixed version uses actual segment durations and cap saturation:

```
rateAt(t) = rateSchedule[min(t, len-1)]
lazy: t=0
  while t < ticks and storage < cap:
    rate = rateAt(t)
    if rate == 0: t++; continue
    segEnd = first t' >= t with rateAt(t') != rate (or ticks)
    potential = rate * (segEnd - t)
    room = cap - storage
    if potential <= room: storage += potential; balance += potential; t = segEnd
    else:
      fullTicks = room / rate
      storage += fullTicks*rate; balance += fullTicks*rate; t += fullTicks
      if t < ticks and storage < cap: add min(rate, cap-storage); t++
      break  // saturated
```

## Parity tests (settlement-harness.js)
- Fixed cases include reviewer example: rates [0,0,0,100,100,200], ticks 2/6/10 -> 0/400/1200 EXACT.
- 100,000 deterministic randomized comparisons covering: rate changes, capacity changes, fractional production (micro rates), power interruptions (zero segments), construction completion (rate->0 then resume), temporary bonuses (high-rate segments), sabotage/EMP (zero-rate segments), collection/restart, offline production (long ticks), zero elapsed (ticks=0), max storage (initial==cap), simultaneous modifiers (mixed segments).
- Exit code 0 only if ALL comparisons pass; any mismatch exits 1.

## Units and rounding
Integer micro-units (6 decimals). No floating-point balances. Truncation toward zero; remainder allocated explicitly (saturation tick handles remainder). No Math.round in parity.

## Limitations
Model validates the mathematical contract; production integration requires the Neon implementation in MIGRATION_INTEGRATION_PLAN.md. empirical-benchmark measures in-memory JS query logic, not Postgres.
