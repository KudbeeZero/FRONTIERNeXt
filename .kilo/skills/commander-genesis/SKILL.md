---
name: commander-genesis
description: "Commander Genesis Protocol design: one persistent Commander per player, 10 DNA traits (0-100 scale, 500-point genesis cap), 5 archetypes (sentinel/phantom/reaper/architect/diplomat), exponential XP curve, 5 mastery tiers, 3 specialization branches, max 5 prestiges, ARC-3 ASA NFT = identity only (zero on-chain stats), gameplay-earned progression only, deterministic recommendations (no LLM override). Use for Commander system design, DNA math, progression curves, balance validation, and ASA integration questions."
---

# Commander Genesis Skill

## Core Principle

**One Commander. One persistent identity. One evolving history.**

Every player has exactly one active Commander at a time. The Commander survives across battles, territories, and sessions, accumulates experience, and forms emotional attachment through personality and memory.

## DNA Matrix (10 Traits, 0-100 Scale)

| Trait | ID | Effect | Range |
|-------|----|--------|-------|
| Intelligence | INT | Research speed, upgrade cost reduction, tactical analysis | 10-90 |
| Leadership | LDR | Defense efficiency, territory influence, troop morale | 10-90 |
| Aggression | AGG | Attack power, pillage rate, conquest speed | 10-90 |
| Loyalty | LOY | Territory defense, revolt resistance, retention | 10-90 |
| Adaptability | ADP | Terraforming speed, biome transition penalty | 10-90 |
| Engineering | ENG | Construction speed, building cost reduction, repair | 10-90 |
| Logistics | LOG | Resource transport, storage capacity, supply efficiency | 10-90 |
| Diplomacy | DIP | Faction standing, trade rates, negotiation | 10-90 |
| Tactical Awareness | TAC | Battle preview accuracy, ambush detection, retreat | 10-90 |
| Resilience | RES | Lock time reduction, battle survival, recovery | 10-90 |

**Modifier formula**: `1.0 + (trait - 50) * 0.002` → range 0.90 to 1.10 (±10% per trait)

**Genesis budget**: 500 points total across 10 traits. Base 50 each. Archetype biases must sum to zero (no net point creation).

## Five Archetypes

| Archetype | Specialty | DNA Bias | Base Special Ability |
|-----------|-----------|----------|---------------------|
| Sentinel | Defense, fortification, retention | LDR+15, LOY+15, RES+10, AGG-10 | Fortify (+25% defense, 1h, 24h CD) |
| Phantom | Stealth, sabotage, infiltration | INT+15, ADP+10, DIP+5, RES-10 | Cloak (undetectable, 1 battle, 12h CD) |
| Reaper | Raw offense, conquest | AGG+20, TAC+10, LDR+5, DIP-15 | Annihilate (+50% attack, ignores 25% defense, 6h CD) |
| Architect | Construction, terraforming | ENG+20, INT+10, ADP+10, AGG-15 | Rapid Build (-50% construction time, 12h CD) |
| Diplomat | Trade, diplomacy, faction | DIP+20, INT+10, LOG+10, AGG-20 | Negotiate (-30% trade fees, 1h, 24h CD) |

## Progression

**XP curve**: `floor(5000 * 1.18^(level-1))` — exponential, diminishing returns

| Tier | XP Threshold | DNA Shift Points | Unlock |
|------|-------------|-----------------|--------|
| Novice | 0 | 0 | Base special ability |
| Veteran | 5,000 | 2 | Second special ability slot |
| Elite | 20,000 | 5 | Third special ability slot |
| Legendary | 50,000 | 10 | Prestige eligibility |
| Mythic | 100,000 | 15 | Legacy trait slot |

**Prestige**: Max 5. Resets level to 1, grants permanent Legacy Trait carried across all future Commanders.

**Anti-pay-to-win**: NFT = identity only, stats earned through gameplay, no ASCEND → DNA or XP conversion, one active Commander at a time.

## Existing CommanderAvatar Schema (`shared/schema.ts:648`)

```typescript
interface CommanderAvatar {
  id: string;
  tier: "sentinel" | "phantom" | "reaper";  // NEEDS: architect, diplomat
  name: string;
  attackBonus: number;
  defenseBonus: number;  // BUG: never applied in resolve.ts
  specialAbility: string;
  mintedAt: number;
  totalKills: number;
  lockedUntil?: number;
  // NEEDS: dnaTraits, experience, level, masteryTier, specializations
}
```

## Balance Guardrails

- Max spread: 17% (Guardian defense vs Conqueror defense)
- DNA trait bounds: 10-90, enforced server and client
- XP cap per battle: 200
- Prestige limit: 5 per account
- Commander lock: 12 hours after battle deployment

## Files

- `FRONTIER_AUDIT_OUTPUT/FRONTIER_COMMANDER_GENESIS.md` — Core design
- `FRONTIER_AUDIT_OUTPUT/COMMANDER_DNA_MATRIX.csv` — Trait matrix
- `FRONTIER_AUDIT_OUTPUT/COMMANDER_PROGRESSION.md` — XP, tiers, prestige
- `FRONTIER_AUDIT_OUTPUT/COMMANDER_GAMEPLAY_INTEGRATION.md` — Gameplay mapping
- `FRONTIER_AUDIT_OUTPUT/COMMANDER_ASA_ARCHITECTURE.md` — ASA integration
- `FRONTIER_AUDIT_OUTPUT/COMMANDER_BALANCE_EXAMPLES.md` — Numerical examples
- `FRONTIER_AUDIT_OUTPUT/COMMANDER_IMPLEMENTATION_ROADMAP.md` — 10-phase plan
- `FRONTIER_AUDIT_OUTPUT/COMMANDER_GENESIS_READINESS_REPORT.md` — Readiness assessment
- `FRONTIER_AUDIT_OUTPUT/COMMANDER_GENESIS_ACCEPTANCE_TESTS.md` — 34 deterministic tests