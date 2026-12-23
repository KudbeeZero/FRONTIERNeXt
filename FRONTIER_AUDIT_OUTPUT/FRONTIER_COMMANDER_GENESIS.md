# FRONTIER — Commander Genesis Protocol

**Design Document** | Phase 6A | Architecture Only | No Code Changes

---

## 1. Core Principle

**One Commander. One persistent identity. One evolving history.**

Every player has exactly one active Commander at a time. The Commander is a persistent character that:
- Survives across battles, territories, and game sessions
- Accumulates experience, scars, and reputation
- Forms an emotional attachment through personality and memory
- Connects gameplay, the Tactical AI Terminal, the Commander NFT, and the player's civilization into a single coherent experience

The Commander is not a consumable item. It is a **companion character** that players develop an emotional attachment to over months and years.

---

## 2. Existing System Inventory (Read-Only)

Before proposing changes, here is what already exists in the Frontier codebase:

| Component | File | What it provides |
|-----------|------|------------------|
| `CommanderAvatar` | `shared/schema.ts:648` | id, tier, name, attackBonus, defenseBonus, specialAbility, mintedAt, totalKills, lockedUntil |
| `COMMANDER_INFO` | `shared/schema.ts:661` | Tier stats: sentinel (10/10, Fortify, 1 concurrent), phantom (18/6, Cloak, 2), reaper (30/5, Annihilate, 3) |
| `CommanderPersona` | `shared/commander.ts:7` | Faction-based personas: ORACLE (NEXUS-7), MARSHAL KESTREL (KRONOS), CAPTAIN ROOK (VANGUARD), VEIL (SPECTRE) |
| `COMMANDER_LOCK_MS` | `shared/schema.ts:646` | 12 hours per deployment lock |
| `SpecialAttackInfo` | `shared/schema.ts:710` | orbital_strike, emp_blast, siege_barrage, sabotage with costs/cooldowns/tiers |
| `COMMANDER_MINT_ASCEND` | `shared/economy-config.ts:121` | sentinel=10/50, phantom=25/150, reaper=50/400 ASCEND (test/prod) |
| Commander evaluation | `client/lib/battlePlanner.ts` | maxConcurrentAttacks, locked state, activeBattles, isMaxed/isLocked |
| Commander NFT ASA | `server/services/chain/commander.ts` | 1-of-1 ASA mint, admin custody, opt-in delivery, idempotency |
| Commander Q&A | `server/intelligence/commanderAnswers.ts` | 6 questions: civilization, attention, afford_upgrade, expand, under_attack, vulnerable |
| Commander briefing | `server/intelligence/commanderBriefing.ts` | Territory summary, economy, threats, attention, upgrades |

**Gap**: The existing Commander is a thin wrapper — tier-based stats only, no DNA, no personality evolution, no memory, no progression beyond totalKills, no emotional attachment. Commander Genesis fills this gap.

---

## 3. Design Philosophy

### 3.1 Emotional Attachment

Players bond with characters that:
- Have a **name and face** they recognize
- **Remember** shared victories and defeats
- **Grow** alongside the player's civilization
- Have **distinct personalities** that react differently to the same situation
- Show **scars and wear** from battles fought

### 3.2 One Commander, Not Many

Existing system supports multiple commanders in `players.commanders[]`. Commander Genesis makes one Commander primary:
- All other commanders are retired/advisors
- The active Commander gains all experience
- Switching commanders carries a cost (re-adjustment period)
- This prevents "commander hoarding" and ensures emotional investment

### 3.3 Deterministic, Not Generative

All Commander recommendations derive from **game rules and data**, never from LLM-generated text that could override mechanics. Generated text is cosmetic flavor only — it can explain *why* a recommendation was made, but never change *what* was recommended.

---

## 4. Commander DNA Matrix

See `COMMANDER_DNA_MATRIX.csv` for the full trait matrix.

**Ten DNA traits** (0–100 scale, inherited at genesis, evolve slowly):
| Trait | Effect |
|-------|--------|
| Intelligence | Research speed, upgrade cost reduction, tactical analysis accuracy |
| Leadership | Troop morale, defense efficiency, territory influence gain |
| Aggression | Attack power, pillage rate, conquest speed |
| Loyalty | Territory defense, revolt resistance, commander retention |
| Adaptability | Terraforming speed, biome transition penalty reduction |
| Engineering | Construction speed, building cost reduction, repair rate |
| Logistics | Resource transport, storage capacity, supply line efficiency |
| Diplomacy | Faction standing, trade rates, negotiation outcomes |
| Tactical awareness | Battle preview accuracy, ambush detection, retreat preservation |
| Resilience | Commander lock time reduction, battle survival, recovery speed |

**Tradeoff system**: DNA points total 500 at genesis. Raising one trait requires lowering another. No Commander can max all traits — this creates distinct identities and meaningful choices.

**Advancement limits**:
- DNA traits can shift ±5 total points per prestige level
- No trait can exceed 90 or fall below 10
- Evolution is slow: maximum 2 trait points per month per trait
- This prevents power creep and preserves Commander identity

---

## 5. Commander Origins

Five archetypes with distinct gameplay identities:

### 5.1 The Sentinel — "Guardian of the Perimeter"
- **Origin**: Frontier defense force, raised on border worlds
- **Specialty**: Defense, fortification, territory retention
- **DNA bias**: Leadership +15, Loyalty +15, Resilience +10, Aggression -10
- **Starting special ability**: Fortify (defense bonus on owned plots)
- **Personality**: Cautious, protective, speaks in measured tones
- **Visual**: Heavy armor, shield emblem, muted colors

### 5.2 The Phantom — "Shadow in the Systems"
- **Origin**: Intelligence corps, deep-cover operative
- **Specialty**: Stealth, sabotage, infiltration
- **DNA bias**: Intelligence +15, Adaptability +10, Diplomacy +5, Resilience -10
- **Starting special ability**: Cloak (temporary stealth for attack fleets)
- **Personality**: Wry, observant, speaks in riddles and half-truths
- **Visual**: Dark cloak, hooded, obscured face

### 5.3 The Reaper — "Breaker of Lines"
- **Origin**: Shock troops, planetary assault specialist
- **Specialty**: Raw offense, conquest, battle dominance
- **DNA bias**: Aggression +20, Tactical awareness +10, Leadership +5, Diplomacy -15
- **Starting special ability**: Annihilate (overwhelming force, bypasses some defenses)
- **Personality**: Direct, aggressive, speaks in commands
- **Visual**: Ornate battle armor, weapon visible, aggressive stance

### 5.4 The Architect — "Builder of Worlds"
- **Origin**: Civil engineering corps, terraforming specialist
- **Specialty**: Construction, terraforming, resource development
- **DNA bias**: Engineering +20, Intelligence +10, Adaptability +10, Aggression -15
- **Starting special ability**: Rapid Build (construction time reduction)
- **Personality**: Methodical, precise, speaks about plans and structures
- **Visual**: Toolbelt, blueprint tablet, practical clothing

### 5.5 The Diplomat — "Voice of the Frontier"
- **Origin**: Faction liaison corps, trade negotiator
- **Specialty**: Trade, diplomacy, faction leadership
- **DNA bias**: Diplomacy +20, Intelligence +10, Logistics +10, Aggression -20
- **Starting special ability**: Negotiate (reduced trade costs, improved faction standing)
- **Personality**: Charming, measured, speaks about relationships and mutual benefit
- **Visual**: Fine clothing, faction insignia, open posture

---

## 6. Progression System

See `COMMANDER_PROGRESSION.md` for full details.

### 6.1 Experience (XP)
- Earned from: battles won, territories held, buildings completed, resources produced, civilian milestones
- Soft cap: XP required increases exponentially; diminishing returns after level 50
- No hard cap — players can always progress, but slower

### 6.2 Mastery Tiers
| Tier | XP Required | DNA Shift Points | Unlock |
|------|-------------|------------------|--------|
| Novice | 0 | 0 | Base special ability |
| Veteran | 5,000 | 2 | Second special ability |
| Elite | 20,000 | 5 | Third special ability |
| Legendary | 50,000 | 10 | Prestige eligibility |
| Mythic | 100,000 | 15 | Legacy trait |

### 6.3 Specialization Trees
Three branches, pick one per mastery tier:
- **Military Doctrine**: Offensive tactics, siege, defense, flanking
- **Civilian Leadership**: Production, trade, terraforming, construction
- **Operations**: Logistics, intelligence, diplomacy, resilience

### 6.4 Prestige and Legacy
- Prestige resets Commander level to 1 but grants a permanent Legacy Trait
- Legacy Traits carry across all future Commanders on the account
- Maximum 5 prestiges — prevents infinite power accumulation
- Commander history (battles, territories, decisions) is retained after prestige

### 6.5 Anti-Pay-to-Win Protections
- Commander NFT (ASA) proves ownership but does NOT grant stats
- All stats earned through gameplay only
- ASCEND spent on minting buys the NFT identity, not power
- No real-money purchases for DNA traits or experience
- Transferring a Commander NFT transfers the identity but NOT the off-chain progression (optional — see ASA architecture)

---

## 7. Commander Personality and Memory

### 7.1 Memory Categories
The Commander remembers events that influence future recommendations:

| Memory Type | Triggers | Influence |
|-------------|----------|-----------|
| Successful battles | Win in defense or offense | Recommends similar tactics, higher confidence |
| Failed invasions | Lost attack battle | Warns against similar targets, suggests preparation |
| Lost territories | Territory captured by enemy | Prioritizes recovery, suggests fortification |
| Player decisions | Build/upgrade choices made | Aligns recommendations with player's style |
| Trusted allies | Factions helped, trades completed | Suggests cooperation, trade routes |
| Rival commanders | Enemy commanders who defeated this one | Tracks win/loss against specific rivals |
| Economic crises | Resource shortages, storage full | Suggests production focus, expansion |
| Civilization milestones | First territory, first upgrade, first faction join | Celebrates, contextualizes progress |

### 7.2 Memory → Recommendation Pipeline (Deterministic)
```
Event → Memory Record → Pattern Match → Recommendation Modifier → Rule Validation → Output
```

**Critical rule**: Generated text (flavor, personality voice) can explain recommendations but never override them. All mechanical effects come from rule-based evaluation of game state.

### 7.3 Memory Decay
- Battle memories: 90-day half-life
- Territory losses: 180-day half-life (longer emotional impact)
- Economic crises: 30-day half-life
- Civilization milestones: Permanent (never decay)
- Player decisions: Permanent (shape personality)

---

## 8. Commander and the Tactical AI Terminal

The Commander speaks through the existing Tactical AI Terminal interface:
- `CommanderContext` (shared/commander.ts:87) extended with DNA traits and memory
- `CommanderReply` (shared/commander.ts:105) extended with reasoning trace
- 6 existing questions + new Commander-specific questions:
  - "How do you feel about this territory?"
  - "What have we learned from our defeats?"
  - "Who is our greatest rival?"
  - "What should we build next?"

---

## 9. Security Follow-Up Items

For Claude's attention:

### 9.1 Proxy Allowlist Correction (from Phase 5B validation)
The Phase 5 proxy (`/api/*` → port 5000) forwards ANY GET request, including:
- `/api/dev/tools/*` (administrative endpoints)
- `/api/actions/*` (write endpoints)

**Required fix**: Add explicit allowlist:
```
/api/game/slim-state, /api/game/state, /api/game/parcel/*, /api/game/player/*,
/api/factions, /api/economics, /api/territory-map, /api/intelligence/commander-answer,
/api/intelligence/commander-briefing
```

### 9.2 LocalNet/TestNet Identity Discrepancy
The Frontier server reports `"network": "Algorand TestNet"` in `/api/economics` even when running locally. This is because `APP_ENV` is unset, causing `appEnv()` to return null and defaulting to testnet. The Commander ASA architecture must account for this — Commander NFTs minted locally are actually on TestNet.

---

## 10. File Inventory

| File | Purpose |
|------|---------|
| `FRONTIER_COMMANDER_GENESIS.md` | This document — core design principles |
| `COMMANDER_DNA_MATRIX.csv` | Ten DNA traits, tradeoffs, advancement limits |
| `COMMANDER_PROGRESSION.md` | XP, mastery tiers, specialization trees, prestige |
| `COMMANDER_ASA_ARCHITECTURE.md` | Algorand ASA integration design |
| `COMMANDER_GAMEPLAY_INTEGRATION.md` | Gameplay effect mapping across all systems |
| `COMMANDER_BALANCE_EXAMPLES.md` | Numerical examples, counters, diminishing returns |
| `COMMANDER_IMPLEMENTATION_ROADMAP.md` | Implementation plan, dependencies, risks |

---

## Next Steps for Implementation

1. Review and approve `COMMANDER_DNA_MATRIX.csv` trait definitions
2. Extend `CommanderAvatar` schema with DNA fields
3. Create Commander memory/event store
4. Implement progression calculation (pure functions, testable)
5. Design ASA metadata schema for Commander DNA
6. Build gameplay effect multipliers from DNA traits
7. Add Commander-specific terminal questions
8. Write unit tests for all progression math
