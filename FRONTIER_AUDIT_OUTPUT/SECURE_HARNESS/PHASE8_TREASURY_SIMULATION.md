# FRONTIER Treasury Economics Lab

**Status:** Design specification (simulation prototype to build)  
**Scope:** Interactive economic laboratory for ASCEND tokenomics  
**Constraint:** All values are experimental simulation parameters. No tokenomics finalized. No financial returns implied.

---

## 1. Purpose

An interactive simulation of the ASCEND economy to explore supply dynamics, emissions, burns, and allocation before any on-chain parameters are locked. Adjustable parameters and reproducible scenarios.

---

## 2. Adjustable Parameters

| Parameter | Description | Default | Range |
|-----------|-------------|---------|-------|
| totalSupply | Total ASCEND supply (ASCEND) | 1,000,000,000 | 0–10^12 |
| circulatingSupply | Initially circulating ASCEND | 0 | 0–totalSupply |
| dailyEmissions | New ASCEND issued per day | 10,000 | 0–10^9 |
| resourceGeneration | Resources generated per player per day | 100 | 0–10^6 |
| upgradeCost | ASCEND cost of a plot upgrade | 50 | 0–10^6 |
| tokenBurns | ASCEND burned per day (fees, sinks) | 2,000 | 0–10^9 |
| developerAllocation | % of supply to developer reserve | 20% | 0–100% |
| factionTreasury | % of supply to faction treasuries | 30% | 0–100% |
| seasonalRewardPool | % of supply to seasonal rewards | 25% | 0–100% |
| ecosystemReserves | % of supply to ecosystem reserve | 15% | 0–100% |
| landownerRoyalties | % of transaction volume to landowners | 5% | 0–50% |
| subplotOwnership | Number of subplots per center plot | 8 | 1–16 |
| marketplaceFees | % fee on marketplace transfers | 2.5% | 0–20% |
| activePlayerPopulation | Number of active players | 10,000 | 0–10^6 |

**Allocation constraint:** developerAllocation + factionTreasury + seasonalRewardPool + ecosystemReserves must sum to 100%.

---

## 3. Simulation Periods

| Period | Days | Use Case |
|--------|------|----------|
| Short | 7 | Immediate post-launch dynamics |
| Standard | 30 | Monthly emissions and burn cycle |
| Quarter | 90 | Seasonal reward evaluation |
| Year | 365 | Annual runway and treasury health |

Capped at 365 days for safety.

---

## 4. Outputs Shown

| Output | Meaning |
|--------|---------|
| Inflation | Daily supply growth rate (%) |
| Deflation | Net burn vs issuance (positive = deflationary) |
| Treasury runway | Days until reserve depletion at current burn |
| Source/sink balance | Issuance vs burn vs sinks per day |
| Reward sustainability | Days the seasonal reward pool lasts at current distribution |
| Wealth concentration | Gini-like measure of token distribution across players |
| Resource shortages | Days until resource storage capacity is exceeded |
| Inactive player impact | Effect of X% players stopping activity on emissions/burns |

---

## 5. Deterministic, Reproducible Scenarios

Each scenario uses fixed seeds and parameters. Running the same scenario twice produces identical output. Example scenario:

```
name: "Launch Month"
days: 30
dailyEmissions: 10000
dailyBurn: 2000
activePlayers: 10000
allocation: { developer: 20, faction: 30, seasonal: 25, ecosystem: 15 }
```

---

## 6. What This Is Not

- Not a tokenomics finalization.
- Not financial advice.
- Not a promise of ASCEND value or returns.
- Not connected to the real Algorand ledger.
- Not a substitute for independent economic audit.

---

## 7. Implementation Plan (Phase 8)

Build as an interactive HTML/JS lab (or extend `FRONTIER_TOKEN_HARNESS.html`) with:
- Parameter sliders for all adjustable values
- Period selector (7/30/90/365 days)
- Deterministic simulation engine (integer micro-ASCEND)
- Charts for supply, inflation, runway, concentration
- Exportable scenario JSON for reproducibility
