# FRONTIER Treasury Model

**Status:** Prototype (offline simulation)  
**Location:** `FRONTIER_AUDIT_OUTPUT/SECURE_HARNESS/docs/FRONTIER_TREASURY_MODEL.md`  
**Engine:** `engine/policy-engine.js` — `TreasuryTwin` class  
**Tests:** `tests/acceptance-tests.js` — treasury reconcile, mint, burn, transfer, allocation

---

## 1. Purpose

An offline deterministic simulation of the ASCEND economy: issuance, circulating supply, resource sinks, permanent burns, development allocations, player rewards, faction treasuries, prize pools, land royalties, marketplace fees, and economic reserves. All accounting uses **integer smallest-unit (micro-ASCEND)** to eliminate floating-point drift.

## 2. Unit of Account

| Unit | Value |
|------|-------|
| 1 ASCEND | 1,000,000 micro-ASCEND |
| Smallest unit | 1 micro-ASCEND (integer) |

All treasury operations (`mint`, `burn`, `transfer`, `allocate`) operate on integers. `micro(ascend)` and `ascend(micro)` convert.

## 3. Core Invariants

**Reconcile invariant (must always hold):**
```
issuance − burned == sum(all account balances) + sum(all reserves)
```

`TreasuryTwin.reconcile()` returns `{ ok, expected, actual, drift }`. `ok === true` and `drift === 0` required after every operation.

**Allocation invariant:** Allocation percentages must sum to exactly 100. `allocate()` rejects otherwise.

**Conservation invariant:** `transfer()` conserves total supply (sender −X, receiver +X, net 0).

## 4. Operations

| Operation | Effect | Constraint |
|-----------|--------|------------|
| `mint(to, amountMicro)` | +balance, +issuance | amountMicro > 0 |
| `burn(from, amountMicro)` | −balance, +burned | sufficient balance |
| `transfer(from, to, amountMicro)` | −sender, +receiver | sufficient sender balance |
| `allocate([{name,percent}])` | earmark supply into reserves | percents sum to 100; sufficient issuance account balance |

## 5. Deterministic Simulation (30 / 90 / 365 days)

`treasury.simulate(days, dailyIssuanceMicro, dailyBurnMicro)` projects supply over N days:

```
day_n supply = supply_0 + n*dailyIssuance − n*dailyBurn
```

Configurable daily issuance and burn. Capped at 365 days for safety.

## 6. Configurable Percentages

`allocate()` accepts named allocations with percentages. Example (sums to 100):
- player_rewards: 50%
- faction_treasury: 30%
- reserve: 20%

Amounts computed as `floor(supply * percent / 100)`, earmarked from the issuance account into named reserves so reconcile stays balanced (no double-counting).

## 7. Seed Data (demo)

| Account | Balance (ASCEND) |
|---------|-----------------|
| treasury:issuance | 0.5000 |
| player:alice | 1.9500 |
| player:bob | 1.0000 |

| Reserve | Balance (ASCEND) |
|---------|-----------------|
| player_rewards | 5.0000 |
| faction_treasury | 3.0000 |
| reserve | 1.0000 |

Issued: 10.0000 ASCEND · Burned: 0.1500 ASCEND · Circulating: 9.8500 ASCEND · Reconcile: PASS (zero drift).

## 8. Simulated vs Real

This is an **offline simulation**. It does not move real ASCEND, does not touch the Algorand ledger, and does not enforce anything in the running application. The real ASCEND ASA is 755818217 on TestNet.
