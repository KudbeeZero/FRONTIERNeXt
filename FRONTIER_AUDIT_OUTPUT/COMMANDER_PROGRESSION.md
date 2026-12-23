# FRONTIER — Commander Progression System

**Design Document** | Phase 6A | Architecture Only | No Code Changes

---

## 1. Overview

Commander progression is the mechanism by which a Commander grows from a rookie officer into a legendary figure. Progression is **gameplay-earned only** — no real-money purchases can buy DNA traits, experience, or mastery levels. The Commander NFT (ASA) proves ownership but carries zero inherent power.

---

## 2. Experience (XP)

### 2.1 XP Sources

| Source | XP Amount | Conditions |
|--------|-----------|------------|
| Battle won (defense) | 100 | Defender victory, any troop count |
| Battle won (offense) | 150 | Attacker victory, scales with defender strength |
| Battle lost | 25 | Participation award, loss is a lesson |
| Territory held (per day) | 10 | Per owned parcel, daily tick |
| Building completed | 50 | Per building level completed |
| Terraforming action | 30 | Per terraform level advanced |
| Civilization milestone | 500 | First territory, first upgrade, first faction join |
| Commander special ability used | 75 | Per successful special ability activation |
| Rival commander defeated | 200 | Defeating a named enemy Commander in battle |

### 2.2 XP Curve

XP required for each level follows an exponential curve with diminishing returns:

```
XP(level) = floor(5000 * 1.18^(level-1))
```

| Level | XP Required | Cumulative XP |
|-------|-------------|---------------|
| 1 | 0 | 0 |
| 2 | 5,000 | 5,000 |
| 3 | 5,900 | 10,900 |
| 4 | 6,962 | 17,862 |
| 5 | 8,215 | 26,077 |
| 10 | 21,848 | 119,298 |
| 20 | 137,844 | 1,590,294 |
| 30 | 870,241 | 16,267,217 |
| 40 | 5,494,460 | 142,137,979 |
| 50 | 34,700,000 | 1,355,479,443 |

**Soft cap**: After level 50, XP requirements increase by 25% per level. Progression becomes a long-term commitment.

**No hard cap**: Players can always progress, but each level takes meaningfully longer.

---

## 3. Mastery Tiers

| Tier | XP Threshold | DNA Shift Points | Unlock |
|------|-------------|------------------|--------|
| Novice | 0 | 0 | Base special ability |
| Veteran | 5,000 | 2 | Second special ability slot |
| Elite | 20,000 | 5 | Third special ability slot |
| Legendary | 50,000 | 10 | Prestige eligibility |
| Mythic | 100,000 | 15 | Legacy trait slot |

### 3.1 DNA Shift Points

Each mastery tier grants DNA Shift Points that can be spent to adjust DNA traits:
- Cost: 1 point shifts 1 trait point (±1)
- Maximum shift per trait per shift: ±2
- Shifts are permanent for that Commander
- Cannot push a trait above 90 or below 10

---

## 4. Specialization Trees

Three branches. At each mastery tier (Veteran, Elite, Legendary, Mythic), the Commander gains one specialization point to spend in any branch.

### 4.1 Military Doctrine Branch

| Level | Specialization | Effect |
|-------|---------------|--------|
| 1 | Siege Tactics | +5% siege damage against defensive structures |
| 2 | Flanking Maneuver | +10% attack win chance when attacker outnumbers |
| 3 | Defensive Posture | +10% defense bonus when defending owned territory |
| 4 | Blitzkrieg | -15% troop cost for rapid attacks (cooldown: 24h) |
| 5 | Scorched Earth | Pillaging yields +20% resources but -10 territory influence |

### 4.2 Civilian Leadership Branch

| Level | Specialization | Effect |
|-------|---------------|--------|
| 1 | Efficient Construction | -5% building cost and time |
| 2 | Terraforming Master | -10% terraforming cost and time |
| 3 | Resource Optimization | +5% production rate on owned parcels |
| 4 | Logistics Network | +10% storage capacity on all owned parcels |
| 5 | Civil Administrator | +10% ASCEND earnings from territory |

### 4.3 Operations Branch

| Level | Specialization | Effect |
|-------|---------------|--------|
| 1 | Intelligence Network | Reveal enemy defense level on adjacent plots |
| 2 | Diplomatic Immunity | -10% trade fees with friendly factions |
| 3 | Rapid Deployment | -20% Commander lock time after battle |
| 4 | Crisis Management | +20% resource generation during economic crisis |
| 5 | Strategic Reserve | +1 max concurrent attack |

---

## 5. Prestige and Legacy

### 5.1 Prestige

At level 50+ (Mythic tier), the Commander may Prestige:

**Cost**: All XP, all specialization points, all DNA shift points spent on this Commander

**Reward**: One permanent Legacy Trait carried across ALL future Commanders on the account

**What resets**:
- Level → 1
- XP → 0
- Specialization points → 0
- DNA shift points → 0 (base DNA restored)
- Special ability slots → 1 (base only)

**What persists**:
- Total kills (battle record)
- Battle history (wins/losses against specific rivals)
- Territory capture count
- Civilization milestones reached
- Legacy Traits from previous prestiges
- Commander NFT ownership (ASA unchanged)
- Name and visual identity (can be changed)

### 5.2 Legacy Traits

| Legacy Trait | Prestige Cost | Effect (all future Commanders) |
|-------------|---------------|-------------------------------|
| Veteran's Instinct | 1st Prestige | +5 starting DNA points at genesis |
| Battle-Hardened | 2nd Prestige | -10% Commander lock time |
| Master Tactician | 3rd Prestige | +1 max concurrent attack |
| Civilization Builder | 4th Prestige | +5% starting territory influence |
| Immortal Commander | 5th Prestige | Commander cannot be permanently lost |

**Maximum prestiges**: 5. After 5th prestige, Commander is "Immortal" — no further prestige possible.

---

## 6. Anti-Power-Accumulation Protections

### 6.1 Diminishing Returns
- XP curve grows exponentially
- DNA trait caps at 90/10
- Specialization effects have diminishing returns (each subsequent level gives 75% of previous)

### 6.2 No Pay-to-Win
- Commander NFT mint cost (ASCEND) buys identity only
- All stats, DNA, specializations earned through gameplay
- No real-money purchases for progression
- Transferring Commander NFT transfers identity, NOT off-chain progression (optional)

### 6.3 Cooldowns
- Commander lock after battle deployment: 12 hours (base)
- Special ability cooldowns: 20–30 minutes (by ability type)
- Prestige cooldown: 7 days between prestiges

---

## 7. Progression Math (Pure Functions)

All progression calculations are pure, deterministic functions:

```
calculateLevel(xp) → level
calculateXpForLevel(level) → requiredXp
calculateDnaShiftCost(points) → ascendCost
calculatePrestigeLevel(totalKills, battlesWon, territoriesCaptured) → prestigeEligible
calculateSpecializationEffect(branch, level, context) → multiplier
```

These functions are server-side authoritative and testable in isolation.

---

## 8. Commander History Record

The Commander retains a permanent record:

```typescript
interface CommanderHistory {
  totalBattles: number;
  battlesWon: number;
  battlesLost: number;
  territoriesCaptured: number;
  territoriesLost: number;
  totalResourcesMined: Stock;
  totalAscendEarned: number;
  totalAscendSpent: number;
  rivalsDefeated: Record<commanderId, { wins: number; losses: number }>;
  milestones: Milestone[];
  prestigedCount: number;
  legacyTraits: LegacyTrait[];
}
```

This record is retained after prestige and after Commander NFT transfer (optional).

---

## 9. Balance Safeguards

| Safeguard | Mechanism |
|-----------|-----------|
| XP cap per battle | Max 200 XP per single battle |
| DNA trait bounds | 10–90, enforced at all times |
| Prestige limit | Maximum 5 prestiges per account |
| Specialization cooldown | 7 days between specialization respecs |
| Commander lock | 12 hours after battle deployment prevents spam |
| No stat inheritance | DNA shifts don't carry to new Commanders (only Legacy Traits) |
