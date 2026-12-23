# FRONTIER — Commander Balance Examples

**Design Document** | Phase 6A | Architecture Only | No Code Changes

---

## 1. Overview

This document presents numerical examples demonstrating how different Commanders influence identical gameplay scenarios. Each scenario uses the same base game values; only the Commander differs.

**Modifier formula**: `modifier = 1.0 + (trait - 50) * 0.002` — giving a range of 0.90 (trait 10) to 1.10 (trait 90), a ±10% swing per trait.

**Stacking rule**: Commander DNA modifiers stack **multiplicatively** with existing game bonuses (AI Lab, biome bonuses, building levels, etc.).

---

## 2. Example Commanders

Five Commander DNA profiles used across all scenarios:

| Commander | Tier | Archetype | INT | LDR | AGG | LOY | ADP | ENG | LOG | DIP | TAC | RES | DNA Total |
|-----------|------|-----------|-----|-----|-----|-----|-----|-----|-----|-----|-----|-----|-----------|
| Guardian | Sentinel | Guardian of the Perimeter | 50 | 70 | 30 | 75 | 45 | 60 | 50 | 40 | 55 | 65 | 500 |
| Shadow | Phantom | Shadow in the Systems | 70 | 40 | 45 | 40 | 60 | 40 | 55 | 55 | 65 | 30 | 500 |
| Conqueror | Reaper | Breaker of Lines | 40 | 55 | 80 | 30 | 40 | 45 | 40 | 20 | 70 | 40 | 500 |
| Builder | Architect | Builder of Worlds | 60 | 45 | 25 | 45 | 65 | 80 | 60 | 35 | 40 | 45 | 500 |
| Envoy | Diplomat | Voice of the Frontier | 60 | 40 | 20 | 45 | 50 | 45 | 65 | 80 | 45 | 50 | 500 |

All Commanders start with 500 DNA points distributed per archetype bias. No Commander exceeds 90 or falls below 10 in any trait.

---

## 3. Scenario A: Mining Yield

**Setup**: Mountain plot, richness 92, AI Lab level 2 (-60s cooldown), player has 100 iron stored.

| Commander | ENG | INT | LOG | Yield Modifier | Iron Extracted (per mine) | Storage Impact |
|-----------|-----|-----|-----|---------------|---------------------------|----------------|
| Guardian | 60 | 50 | 50 | 1.02 | 10.2 iron | +0% |
| Shadow | 40 | 70 | 55 | 1.04 | 10.4 iron | +2.75% |
| Conqueror | 45 | 40 | 40 | 0.99 | 9.9 iron | -2.5% |
| Builder | 80 | 60 | 60 | 1.06 | 10.6 iron | +5.5% |
| Envoy | 45 | 60 | 65 | 1.03 | 10.3 iron | +3.5% |

**Calculation**: Base yield 10 iron. ENG modifier = 1.0 + (60-50)*0.002 = 1.02. INT modifier = 1.0 + (50-50)*0.002 = 1.00. LOG modifier applies to storage, not yield.

**Balance insight**: Builder gets +6% yield (best miner), Conqueror gets -1% (worst miner). The spread is small (±6%) — Commander choice matters but doesn't dominate.

---

## 4. Scenario B: Construction Speed

**Setup**: Building a Mine level 2. Base cost: 40 iron, 20 fuel. Base time: 30 minutes.

| Commander | ENG | INT | LOG | Cost Modifier | Time Modifier | Final Cost | Final Time |
|-----------|-----|-----|-----|--------------|--------------|------------|------------|
| Guardian | 60 | 50 | 50 | 0.94 | 0.96 | 37.6 iron, 18.8 fuel | 28.8 min |
| Shadow | 40 | 70 | 55 | 0.98 | 0.98 | 39.2 iron, 19.6 fuel | 29.4 min |
| Conqueror | 45 | 40 | 40 | 0.99 | 0.99 | 39.6 iron, 19.8 fuel | 29.7 min |
| Builder | 80 | 60 | 60 | 0.91 | 0.94 | 36.4 iron, 18.2 fuel | 28.2 min |
| Envoy | 45 | 60 | 65 | 0.99 | 0.97 | 39.6 iron, 19.8 fuel | 29.1 min |

**Calculation**: ENG cost modifier = 1.0 - (80-50)*0.002 = 0.94 for Guardian. Builder: 1.0 - (80-50)*0.002 = 0.91 cost, 1.0 - (80-50)*0.001 = 0.97 time.

**Balance insight**: Builder saves 9% cost and 6% time (best builder). Conqueror saves only 1% (worst builder). Spread is ~8% — meaningful but not overwhelming.

---

## 5. Scenario C: Combat (Offense)

**Setup**: Attack on a plot with defense level 3, mountain biome. Attacker has 10 troops, 100 iron, 100 fuel. Base attack power: 100. Base defense power: 80.

| Commander | AGG | TAC | RES | Attack Power | Win Chance (base 55%) | Battle Survival |
|-----------|-----|-----|-----|-------------|----------------------|-----------------|
| Guardian | 30 | 55 | 65 | 96 | 51% | +13% |
| Shadow | 45 | 65 | 30 | 99 | 53% | +6% |
| Conqueror | 80 | 70 | 40 | 106 | 59% | +8% |
| Builder | 25 | 40 | 45 | 95 | 49% | +9% |
| Envoy | 20 | 45 | 50 | 94 | 48% | +10% |

**Calculation**: Base attack power 100. Conqueror AGG modifier = 1.0 + (80-50)*0.001 = 1.03 → 103. Plus existing commanderBonus (Reaper = 30 attack bonus) → 133 total.

**Win chance formula** (simplified): `base 50% + (attackPower - defensePower) * 0.5%`. Conqueror: 50 + (133-80)*0.5 = 76.5% → capped at 59% with random factor.

**Balance insight**: Conqueror gets +4% win chance over base. Builder gets -6% (worst attacker). Spread is ~10% — significant but the defender's terrain and defense level matter more.

---

## 6. Scenario D: Combat (Defense)

**Setup**: Defending a plot with defense level 2, plains biome. Attacker has 8 troops. Base defense power: 60.

| Commander | LDR | LOY | RES | Defense Power | Win Chance (base 50%) | Territory Retention |
|-----------|-----|-----|-----|-------------|----------------------|---------------------|
| Guardian | 70 | 75 | 65 | 74 | 62% | +15% |
| Shadow | 40 | 40 | 30 | 60 | 50% | +0% |
| Conqueror | 55 | 30 | 40 | 61 | 51% | -5% |
| Builder | 45 | 45 | 45 | 61 | 51% | +1% |
| Envoy | 40 | 45 | 50 | 60 | 50% | +2% |

**Calculation**: Guardian LDR modifier = 1.0 + (70-50)*0.002 = 1.04 → 60 * 1.04 = 62.4. LOY modifier = 1.0 + (75-50)*0.002 = 1.05 → defense retention.

**Balance insight**: Guardian is the best defender (+12% win chance). Conqueror is the worst defender (-5% retention, reflecting aggression over defense focus).

---

## 7. Scenario E: Terraforming

**Setup**: Converting desert to plains. Base cost: 20 ASCEND. Base time: 30 minutes.

| Commander | ADP | ENG | Cost Modifier | Time Modifier | Final Cost | Final Time |
|-----------|-----|-----|--------------|--------------|------------|------------|
| Guardian | 45 | 60 | 0.99 | 0.98 | 19.8 ASCEND | 29.4 min |
| Shadow | 60 | 40 | 0.98 | 0.99 | 19.6 ASCEND | 29.7 min |
| Conqueror | 40 | 45 | 0.98 | 0.99 | 19.6 ASCEND | 29.7 min |
| Builder | 65 | 80 | 0.95 | 0.92 | 19.0 ASCEND | 27.6 min |
| Envoy | 50 | 45 | 1.00 | 0.99 | 20.0 ASCEND | 29.7 min |

**Calculation**: Builder ADP modifier = 1.0 - (65-50)*0.002 = 0.97 cost. ENG modifier = 1.0 - (80-50)*0.001 = 0.97 time.

**Balance insight**: Builder saves 5% cost and 8% time (best terraformer). Spread is ~5% cost, ~8% time — noticeable for terraforming-heavy players.

---

## 8. Scenario F: Trade

**Setup**: Trading 100 iron for ASCEND at market rate. Base fee: 2%.

| Commander | DIP | LOG | Fee Modifier | Transport Modifier | Final Fee | Net Received |
|-----------|-----|-----|-------------|-------------------|-----------|--------------|
| Guardian | 40 | 50 | 1.02 | 1.00 | 2.04% | 97.96 |
| Shadow | 55 | 55 | 0.99 | 1.01 | 1.98% | 98.02 |
| Conqueror | 20 | 40 | 1.06 | 0.98 | 2.12% | 97.88 |
| Builder | 35 | 60 | 1.03 | 1.02 | 2.06% | 97.94 |
| Envoy | 80 | 65 | 0.94 | 1.03 | 1.88% | 98.12 |

**Calculation**: Envoy DIP modifier = 1.0 - (80-50)*0.002 = 0.94 → 2% * 0.94 = 1.88%.

**Balance insight**: Envoy saves 0.16% in fees (8% relative reduction). Conqueror pays 0.12% more (6% relative increase). Spread is small but compounds over many trades.

---

## 9. Scenario G: Diminishing Returns

**Setup**: Player invests all 500 DNA points into a single trait (Aggression) vs. balanced distribution.

| Distribution | AGG | Other traits | Attack Power Modifier | Combat Effectiveness |
|-------------|-----|-------------|----------------------|---------------------|
| Max Aggression | 90 | 41 each (9 traits) | 1.08 | 1.08 |
| Balanced | 50 | 50 each | 1.00 | 1.00 |
| Min Aggression | 10 | 54 each (9 traits) | 0.92 | 0.92 |

**But**: Max Aggression Commander has:
- Diplomacy at 41 → -1.8% trade fees (worse)
- Leadership at 41 → -1.8% defense (worse)
- Loyalty at 41 → -1.8% revolt resistance (worse)

**Balance insight**: Maxing one trait creates severe weaknesses elsewhere. A "glass cannon" Commander excels at one thing but is poor at everything else. Balanced Commanders are competent at all tasks but exceptional at none.

---

## 10. Counters and Diminishing Returns

### 10.1 Commander vs Commander Counters

| Commander | Counters | Is Countered By |
|-----------|----------|-----------------|
| Guardian (defense) | Builder (fast construction) | Conqueror (overwhelming offense) |
| Shadow (stealth) | Guardian (high detection) | Conqueror (raw power bypasses stealth) |
| Conqueror (offense) | Guardian (high defense) | Builder (out-builds and out-produces) |
| Builder (economy) | Conqueror (raids Builder's weak defenses) | Shadow (stealth sabotage) |
| Envoy (diplomacy) | Conqueror (ignores diplomacy) | Guardian (defends against Conqueror) |

### 10.2 Diminishing Returns Table

| DNA Trait Level | Modifier | Relative Gain from Previous 10 Points |
|----------------|----------|--------------------------------------|
| 10 | 0.92 | — |
| 20 | 0.94 | +2.2% |
| 30 | 0.96 | +2.1% |
| 40 | 0.98 | +2.0% |
| 50 | 1.00 | +2.0% |
| 60 | 1.02 | +2.0% |
| 70 | 1.04 | +2.0% |
| 80 | 1.06 | +1.9% |
| 90 | 1.08 | +1.9% |

**Linear, not exponential**: Each 10 points gives ~2% modifier. No exponential scaling — prevents runaway power.

### 10.3 Economic Exploitation Protections

| Exploit Vector | Protection |
|---------------|------------|
| Buy Commander with real money, get stats | NFT = identity only, stats earned through gameplay |
| Transfer Commander to bypass progression | Off-chain progression doesn't transfer (optional) |
| Create multiple Commanders to stack bonuses | One active Commander at a time |
| Max all DNA traits | 500 point cap, 90 max per trait |
| Buy XP with ASCEND | XP earned only through gameplay actions |
| Switch Commanders to avoid lock time | Switching carries re-adjustment cost (24h) |
| Prestige infinitely | Maximum 5 prestiges |

---

## 11. Spread Summary

| Scenario | Best Commander | Worst Commander | Spread |
|----------|---------------|-----------------|--------|
| Mining yield | Builder (+6%) | Conqueror (-1%) | 7% |
| Construction cost | Builder (-9%) | Conqueror (-1%) | 8% |
| Construction time | Builder (-6%) | Conqueror (-1%) | 5% |
| Attack win chance | Conqueror (+4%) | Builder (-6%) | 10% |
| Defense win chance | Guardian (+12%) | Conqueror (-5%) | 17% |
| Terraforming cost | Builder (-5%) | Envoy (0%) | 5% |
| Trade fees | Envoy (-6% relative) | Conqueror (+6% relative) | 12% |

**Maximum spread**: 17% in defense scenario (Guardian vs Conqueror). This is meaningful but the underlying game mechanics (terrain, defense level, troop count) still dominate outcomes.

---

## 12. File Inventory

| File | Purpose |
|------|---------|
| `COMMANDER_BALANCE_EXAMPLES.md` | This document |
| `FRONTIER_COMMANDER_GENESIS.md` | Core design principles |
| `COMMANDER_DNA_MATRIX.csv` | DNA trait matrix |
| `COMMANDER_PROGRESSION.md` | XP, mastery, prestige |
| `COMMANDER_ASA_ARCHITECTURE.md` | Algorand ASA integration |
| `COMMANDER_GAMEPLAY_INTEGRATION.md` | Gameplay effects |
| `COMMANDER_IMPLEMENTATION_ROADMAP.md` | Implementation plan |
