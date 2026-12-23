---
name: combat-economy
description: "FRONTIER combat and economy balancing: deterministic battle resolution (resolve.ts), tuning constants (TROOPS_POWER_FACTOR=10, IRON_POWER_FACTOR=0.5, FUEL_POWER_FACTOR=0.8, CRYSTAL_POWER_FACTOR=1.2, MORALE_ATTACK_PENALTY, RAND_FACTOR_MAX=10, PILLAGE_RATE=0.3), commanderBonus flat addition, crystal power bug (unused in resolve.ts), defenseBonus bug (unused for defender), client/server win-chance mismatch, ASCEND economy (calculateAscendPerDay, claim accrual, transfer queue), sabotage debuff (stored but never read by mineResources). Use for combat math, economy calculations, and balance tuning questions."
---

# Combat & Economy Balancing Skill

## Battle Resolution (`server/engine/battle/resolve.ts`)

### Attacker Power Formula
```
rawAttackerPower = troops * 10 + iron * 0.5 + fuel * 0.8 + commanderBonus
```

### Defender Power Formula
```
rawDefenderPower = (defenseLevel * 15 + improvementBonus) * biomeMod
```
Where improvementBonus = sum(level * 5) for turret/shield_gen/fortress

### Random Factor
- `RAND_FACTOR_MAX = 10` → attacker power multiplied by (1 + randFactor/100)
- Range: [-10%, +10%]
- Seeded via mulberry32(input.randomSeed) — deterministic

### Morale Debuff
- `MORALE_ATTACK_PENALTY`: tuning.ts re-exports from schema.ts
- **INCONSISTENCY**: tuning.ts=0.15 vs schema.ts=0.25 — resolve.ts imports from tuning.ts (0.15)

### Crystal Power BUG
- `CRYSTAL_POWER_FACTOR = 1.2` defined in tuning.ts
- Crystal burned contributes via `profileAdapter.ts:354`: `commanderBonus + crystal * CRYSTAL_POWER_FACTOR`
- But `resolve.ts` line 35 only adds `input.commanderBonus` — crystal factor is in commanderBonus already via profileAdapter
- The path is opaque; crystal's effect is not obvious from reading resolve.ts alone

### Commander Defense Bonus BUG
- `CommanderAvatar.defenseBonus` exists (schema.ts:653) and COMMANDER_INFO defines it
- But `resolve.ts` lines 55-77 never add defender's defenseBonus to defender power
- **P1 bug**: defending commander's defense bonus is ignored

## Win-Chance Models (MISMATCH)

**Client** (`client/lib/battlePlanner.ts:284`):
```
winChance = clamp(5, 95, attackerPower / (attackerPower + defenderPower) * 100)
```

**Server** (`resolve.ts`): randFactor ±10% applied to powers, then win/pillage decided

**Result**: Client preview and server result can differ by up to ~10%. **P1 bug**.

## Economy (ASCEND Token)

| Function | File | Description |
|----------|------|-------------|
| calculateAscendPerDay | `shared/economy-config.ts` | Deterministic ASCEND per day per building |
| claimAscend | `server/storage/db.ts:1197` | On-chain transfer queue delivery |
| Mining yield | `server/storage/db.ts:791` | Parcel richness × improvements × yieldMultiplier |
| Storage cap | `server/storage/db.ts:791` | Storage Depot +200 per level |

### Sabotage Debuff BUG
- `sabotageDebuffUntil` stored on player (schema.ts:314)
- **Never read** by `mineResources` — debuff has no effect
- **P1 bug**: sabotage special attack is ineffective

### ASCEND Mint Costs (Commander)
| Tier | Test | Production |
|------|------|------------|
| Sentinel | 10 | 50 |
| Phantom | 25 | 150 |
| Reaper | 50 | 400 |

## Special Attacks

| Type | Cost | Cooldown | Damage | Required Tier |
|------|------|----------|--------|---------------|
| orbital_strike | — | — | — | — |
| emp_blast | — | — | Disable turrets/shields (-2 defense, 10 min) | — |
| siege_barrage | 40 ASCEND | 45 min | 2.0× multiplier, up to 3 nearby plots | reaper |
| sabotage | 10 ASCEND | 15 min | Halve mining yield 30 min | phantom, reaper |

## Files

- `server/engine/battle/resolve.ts` — Deterministic resolver
- `server/engine/battle/tuning.ts` — Combat constants
- `server/engine/battle/profileAdapter.ts` — Launch adapter, crystal power path
- `client/lib/battlePlanner.ts` — Client win-chance preview
- `server/storage/db.ts:791-899` — Mining with sabotage debuff (BUG)
- `shared/economy-config.ts` — Economy constants
- `FRONTIER_AUDIT_OUTPUT/FRONTIER_COMBAT_MODIFIERS.csv` — Combat modifier data
- `FRONTIER_AUDIT_OUTPUT/FRONTIER_RESOURCE_CALCULATIONS.csv` — Resource calculations
- `FRONTIER_AUDIT_OUTPUT/CORRECTED_COMBAT_FINDINGS_FOR_KILO.md` — Corrected combat findings