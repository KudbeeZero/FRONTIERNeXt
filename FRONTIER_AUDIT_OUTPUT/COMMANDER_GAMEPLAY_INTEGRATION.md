# FRONTIER — Commander Gameplay Integration

**Design Document** | Phase 6A | Architecture Only | No Code Changes

---

## 1. Overview

This document maps Commander DNA traits, progression level, and specialization effects across all Frontier gameplay systems. Every effect is a **multiplier or modifier** applied to base game values — never a flat override that bypasses game rules.

**Key principle**: Commander effects amplify what the player already does. They don't create new actions from nothing.

---

## 2. DNA Trait → Gameplay Effect Mapping

Each DNA trait (0–100) provides a modifier calculated as:

```
modifier = 1.0 + (trait - 50) * 0.002
```

This gives a range of 0.90 (at trait 10) to 1.10 (at trait 90) — a ±10% swing per trait.

| Trait | Mining | Terraforming | Construction | Subplots | Combat | Defense | Trade | Diplomacy | Faction | War Room | Tactical Terminal |
|-------|--------|-------------|-------------|----------|--------|---------|-------|-----------|---------|----------|-------------------|
| Intelligence | — | — | — | — | +preview accuracy | — | — | — | — | +analysis depth | +recommendation quality |
| Leadership | — | — | — | — | +morale | +defense | — | — | +standing | — | +morale reports |
| Aggression | — | — | — | — | +attack power | — | — | — | — | +attack planning | +aggressive options |
| Loyalty | — | — | — | — | — | +defense | — | — | +retention | — | +defense priority |
| Adaptability | — | +speed | — | — | — | — | — | — | — | — | +biome options |
| Engineering | — | — | +speed | — | — | — | — | — | — | — | +build options |
| Logistics | — | — | — | — | — | — | +transport | — | — | — | +supply reports |
| Diplomacy | — | — | — | — | — | — | +rates | +standing | +standing | — | +negotiation options |
| Tactical awareness | — | — | — | — | +ambush detect | — | — | — | — | +threat detection | +tactical advice |
| Resilience | — | — | — | — | +survival | +recovery | — | — | — | +defense planning | +recovery advice |

---

## 3. System-by-System Integration

### 3.1 Mining

**Existing mechanic**: `mineResources()` in `server/storage/db.ts:791` extracts yield based on parcel richness and improvements.

**Commander effects**:
- **Intelligence**: +0.2% yield per 10 INT points (better extraction analysis)
- **Engineering**: +0.2% yield per 10 ENG points (better mining equipment)
- **Logistics**: +0.5% storage capacity per 10 LOG points (less waste)

**No Commander effect on**: mine cooldown (that's AI Lab improvement), richness (that's biome)

### 3.2 Terraforming

**Existing mechanic**: `payAndTerraform()` in `client/src/parcelSystem.ts`, terraform costs in `terraformCosts`.

**Commander effects**:
- **Adaptability**: -2% terraform cost per 10 ADP points (familiarity with terrain)
- **Engineering**: -1% terraform time per 10 ENG points (better equipment)
- **Intelligence**: +10% biome analysis accuracy (better target selection)

**No Commander effect on**: terraform cooldown, biome conversion limits

### 3.3 Construction

**Existing mechanic**: `build()` in territory service, building costs and times.

**Commander effects**:
- **Engineering**: -3% building cost per 10 ENG points, -2% build time per 10 ENG points
- **Logistics**: +1% storage capacity per 10 LOG points (warehouse bonus)
- **Intelligence**: -1% upgrade cost per 10 INT points (better planning)

**No Commander effect on**: building level caps (headquarters levels cap other buildings)

### 3.4 Subplots

**Existing mechanic**: 9-subplot model per plot, `subParcelOwnerIds[9]`, `subParcelArchetypes[9]`.

**Commander effects**:
- **Leadership**: +5% subplot influence gain per 10 LDR points
- **Adaptability**: +10% subplot archetype unlock speed per 10 ADP points
- **Logistics**: +5% subplot resource transport per 10 LOG points

**No Commander effect on**: subplot ownership rules, purchase prices

### 3.5 Combat

**Existing mechanic**: `resolve.ts` battle resolution, `deployAttack()` in `db.ts:1474`, commanderBonus in `profileAdapter.ts`.

**Commander effects**:
- **Aggression**: +1% attack power per 10 AGG points
- **Tactical awareness**: +1% ambush detection, +1% retreat preservation per 10 TAC points
- **Resilience**: +1% battle survival per 10 RES points
- **Leadership**: +1% troop morale per 10 LDR points

**Existing commanderBonus**: Already applied via `buildLegacyBattleInput` → `commanderBonus` before `resolve.ts`. Commander Genesis DNA modifiers stack multiplicatively with existing commanderBonus.

**No Commander effect on**: battle outcome determinism (resolve.ts remains deterministic)

### 3.6 Defense

**Existing mechanic**: `defenseLevel` on parcels, building defense improvements.

**Commander effects**:
- **Leadership**: +2% defense efficiency per 10 LDR points
- **Loyalty**: +2% revolt resistance per 10 LOY points
- **Resilience**: +1% repair rate per 10 RES points

### 3.7 Trade

**Existing mechanic**: ASCEND token economy, resource exchange.

**Commander effects**:
- **Diplomacy**: -2% trade fees per 10 DIP points
- **Logistics**: +1% transport efficiency per 10 LOG points
- **Intelligence**: +5% market analysis accuracy per 10 INT points

### 3.8 Diplomacy

**Existing mechanic**: Faction joining/leaving, faction standings.

**Commander effects**:
- **Diplomacy**: +5% faction standing gain per 10 DIP points
- **Intelligence**: +5% negotiation outcome prediction per 10 INT points
- **Leadership**: +3% faction member recruitment per 10 LDR points

### 3.9 Faction Leadership

**Existing mechanic**: Factions table, faction territory counts, faction resources.

**Commander effects**:
- **Loyalty**: +5% faction territory defense per 10 LOY points
- **Diplomacy**: +10% alliance negotiation success per 10 DIP points
- **Leadership**: +5% faction influence projection per 10 LDR points

### 3.10 War Room

**Existing mechanic**: Battle planner, attack origin/target selection.

**Commander effects**:
- **Tactical awareness**: +10% threat detection range per 10 TAC points
- **Aggression**: +5% attack planning speed per 10 AGG points
- **Resilience**: +5% defensive posture analysis per 10 RES points

### 3.11 Tactical AI Terminal

**Existing mechanic**: Commander Q&A (6 questions), Commander briefing, persona responses.

**Commander effects**:
- **Intelligence**: +15% recommendation quality per 10 INT points
- **All traits**: Personality voice shifts based on dominant DNA traits
- **Memory**: Past battle outcomes influence recommendations (see Commander Genesis doc)

**No Commander effect on**: Terminal actions (all require player click — Commander never acts autonomously)

---

## 4. Progression Level Effects

### 4.1 Level-Based Multipliers

| Level Range | XP Multiplier | DNA Shift Points | Special Ability Slots |
|-------------|--------------|------------------|----------------------|
| 1–9 (Novice) | 1.00x | 0 | 1 |
| 10–19 (Veteran) | 1.05x | 2 | 2 |
| 20–29 (Elite) | 1.10x | 5 | 3 |
| 30–39 (Legendary) | 1.15x | 10 | 3 |
| 40–49 | 1.20x | 10 | 3 |
| 50+ (Mythic) | 1.25x | 15 | 3 |

### 4.2 Specialization Branch Effects

| Branch | Level | Effect |
|--------|-------|--------|
| Military Doctrine | 1 | +5% siege damage |
| Military Doctrine | 2 | +10% attack win chance when outnumbering |
| Military Doctrine | 3 | +10% defense on owned territory |
| Military Doctrine | 4 | -15% troop cost for rapid attacks (24h cooldown) |
| Military Doctrine | 5 | +20% pillage, -10% territory influence |
| Civilian Leadership | 1 | -5% building cost/time |
| Civilian Leadership | 2 | -10% terraforming cost/time |
| Civilian Leadership | 3 | +5% production rate |
| Civilian Leadership | 4 | +10% storage capacity |
| Civilian Leadership | 5 | +10% ASCEND earnings |
| Operations | 1 | Reveal enemy defense on adjacent plots |
| Operations | 2 | -10% trade fees with friendly factions |
| Operations | 3 | -20% Commander lock time |
| Operations | 4 | +20% resource generation during crisis |
| Operations | 5 | +1 max concurrent attack |

---

## 5. Commander Special Abilities

Each Commander tier has a base special ability. Additional abilities unlock at mastery tiers.

| Tier | Base Ability | Effect | Cooldown |
|------|-------------|--------|----------|
| Sentinel | Fortify | +25% defense on one plot for 1 hour | 24 hours |
| Phantom | Cloak | Attack fleet becomes undetectable for 1 battle | 12 hours |
| Reaper | Annihilate | +50% attack power, ignores 25% defense | 6 hours |
| Architect | Rapid Build | -50% construction time for one building | 12 hours |
| Diplomat | Negotiate | -30% trade fees for 1 hour | 24 hours |

**Unlocked abilities** (at Veteran, Elite, Legendary, Mythic):
- Second slot: Any one ability from any tier
- Third slot: Any one ability from any tier
- Ability cooldowns are independent

---

## 6. Commander Memory → Gameplay Effects

Memories influence future recommendations but never override rules:

| Memory | Effect on Recommendations |
|--------|--------------------------|
| Successful battle (offense) | Higher confidence in similar attack targets |
| Failed invasion | Warning against similar targets, suggests preparation |
| Lost territory | Priority on recovery, fortification suggestions |
| Player build preference | Aligns build recommendations with player's style |
| Trusted ally | Suggests cooperation, trade routes with that faction |
| Rival commander | Tracks win/loss vs specific rival, suggests counter-strategy |
| Economic crisis | Suggests production focus, expansion pause |
| Civilization milestone | Celebrates, provides context for next steps |

---

## 7. What Commander NEVER Does

| System | Commander Cannot | Reason |
|--------|-----------------|--------|
| Mining | Auto-mine without player action | All actions require player click |
| Construction | Auto-build without player action | Player must initiate |
| Combat | Auto-attack without player command | Player must deploy |
| Trade | Auto-trade without player approval | Player must confirm |
| Battle outcome | Change deterministic result | resolve.ts is authority |
| DNA traits | Exceed 90 or fall below 10 | Hard bounds |
| XP | Be purchased with real money | Gameplay-earned only |
| NFT | Grant stats directly | NFT = identity only |

---

## 8. File Inventory

| File | Purpose |
|------|---------|
| `COMMANDER_GAMEPLAY_INTEGRATION.md` | This document |
| `FRONTIER_COMMANDER_GENESIS.md` | Core design principles |
| `COMMANDER_DNA_MATRIX.csv` | DNA trait matrix |
| `COMMANDER_PROGRESSION.md` | XP, mastery, prestige |
| `COMMANDER_ASA_ARCHITECTURE.md` | Algorand ASA integration |
| `COMMANDER_BALANCE_EXAMPLES.md` | Numerical examples |
| `COMMANDER_IMPLEMENTATION_ROADMAP.md` | Implementation plan |
