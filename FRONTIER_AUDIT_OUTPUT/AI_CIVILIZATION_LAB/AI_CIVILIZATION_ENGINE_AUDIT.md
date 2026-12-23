# AI Civilization Engine Audit

## Current AI Engine — Complete Lifecycle Investigation

### Starting State
- 4 AI factions: NEXUS-7 (expansionist), KRONOS (defensive), VANGUARD (raider), SPECTRE (economic)
- Each starts with exactly 1 territory (plots at indices 5250, 10500, 15750, 21000)
- Starting resources: iron=150, fuel=100, crystal=25
- Starting troops: 5 (all factions)
- No commanders assigned (AI exempt from commander requirements)

### Turn Frequency
- AI turns run every ~60 seconds (game tick interval)
- 60% per-tick rate limit (`Math.random() > 0.4` skip)
- One major action per faction per turn
- Passive resource upkeep runs every turn regardless

### Action Selection
- Each faction rolls weighted random action based on behavior type
- NEXUS-7 (expansionist): 35% expand, 30% attack, 10% mine, 10% recruit, 5% each build/research/defense/recon/economy/recover
- KRONOS (defensive): 25% defense, 20% build, 15% mine, 10% each research/economy/recruit/recover, 5% each expand/recon/attack
- VANGUARD (raider): 40% attack, 15% expand/recruit/recon, 10% recover, 5% each mine/build/research/defense/economy
- SPECTRE (economic): 20% mine/economy/recon, 15% build/research, 10% defense/expand, 5% each recruit/attack/recover

### Resource Regeneration
- Passive: iron += territoryCount*0.4 + buildings*2, fuel += 0.3, crystal += 0.1 (capped at 500/300/100)
- Mining: +5 iron, +3 fuel, +1 crystal per turn (if cooldown passed)
- Collection: collects stored resources when >50 total
- No diminishing returns on mining

### Territorial Expansion
- **CRITICAL BUG:** `tryExpand()` only runs for `expansionist` and `economic` behaviors
- Defensive and raider factions NEVER expand territorially
- Expansion cost: 1 + territoryCount*0.01 (negligible)
- No maximum territory cap or diminishing returns
- Random nearby unowned plot selection (within 0.08 radians)

### Purchase Eligibility
- AI can purchase any unowned plot within range with a price
- No affordability check beyond resource availability
- No cooldown on purchases

### Attack Range
- Base range: 0.11 radians (~630km on Earth's surface)
- VANGUARD: 1.4x range (0.154 radians)
- No terrain or border considerations

### Attack Affordability
- ATTACK_BASE_COST: iron=10, fuel=5
- KRONOS counterattacks only when NEXUS-7 plots within 0.12 radians
- SPECTRE only attacks when iron+fuel >= 120 (stockpile threshold)
- VANGUARD targets highest richness or NEXUS-7 plots specifically

### Troop Commitment
- 1 troop per attack (fixed)
- No troop regeneration beyond recruitment action
- Recruitment: 5 iron + 3 fuel → +1 troop (every 5 troops: +1 commander)
- No troop cap

### Battle Cooldowns
- 60 seconds after any attack
- Global cap: 12 concurrent AI battles
- 60% per-tick rate limit (random skip)

### Commander Requirements
- **AI is EXEMPT from commander requirements** (human players need commanders)
- This gives AI a significant advantage in early game
- No commander deployment, experience, or specialization for AI

### AI-vs-AI Targeting
- NEXUS-7: targets weakest enemy (lowest defense)
- VANGUARD: targets richest plot or NEXUS-7 specifically
- KRONOS: counterattacks only NEXUS-7 when threatened
- SPECTRE: targets richest enemy plot (only when stockpiled)
- No targeting of human players (only enemy AI plots)

### Global Battle Limits
- AI_MAX_ACTIVE_BATTLES = 12
- One action per faction per turn
- No duplicate target coverage

### Failed Actions and Swallowed Errors
- ALL action failures are silently caught (`catch {}`)
- No logging, no retry, no fallback
- Failed purchases, attacks, upgrades silently disappear
- No telemetry on why actions fail

### Expansion Fallback Conditions
- Only runs if no attack happened (`!acted`)
- Only for expansionist and economic behaviors
- No fallback for defensive or raider factions
- No "recovery" action triggers expansion

### ROOT CAUSE: Why VANGUARD and KRONOS Stagnate

1. **VANGUARD (raider):** 
   - Cannot expand (tryExpand restricted to expansionist/economic)
   - Only attacks (40% weight) but attacks require resources and troops
   - Starts with 1 territory, no resource income from mining (1% mine weight)
   - No defensive capability (0.05 defense weight)
   - No economic development (0.05 economy weight)
   - Result: Stuck at 1 territory, cannot grow, cannot sustain attacks

2. **KRONOS (defensive):**
   - Cannot expand (tryExpand restricted to expansionist/economic)
   - Only counterattacks NEXUS-7 (10% attack weight)
   - Fortifies existing territory (defense upgrades)
   - No offensive capability against other factions
   - No expansion mechanism at all
   - Result: Stuck at 1 territory, slowly fortifies but never grows

3. **SPECTRE (economic):**
   - Can expand (tryExpand allowed)
   - Only attacks when stockpiled (iron+fuel >= 120)
   - High resource generation but low military
   - Result: Grows slowly through expansion, rarely attacks

4. **NEXUS-7 (expansionist):**
   - Can expand and attack freely
   - 35% expand + 30% attack = 65% growth-oriented
   - No resource constraints (mining + expansion)
   - Result: Dominates through unchecked expansion

### Why AI Battle Attempts Fail Silently
- `launchAttack()` catches all errors with empty `catch {}`
- Failed attacks (insufficient troops, resource shortage, cooldown) produce no feedback
- No retry logic or alternative action selection
- No logging of failure reasons
- The `tryExpand` fallback only triggers for expansionist/economic, leaving raider and defensive with no recovery path

### Critical Imbalances
1. **Expansion asymmetry:** Only 2 of 4 behaviors can expand
2. **Resource asymmetry:** SPECTRE generates 2x resources but can't convert to territory fast enough
3. **Military asymmetry:** NEXUS-7 and VANGUARD have 1.2-1.3x attack modifiers but VANGUARD can't sustain
4. **Commander exemption:** AI doesn't need commanders, removing a key human-player constraint
5. **No catch-up mechanics:** Weaker factions get no assistance
6. **No diminishing returns:** Expansion cost is negligible (1 + 0.01*territories)
7. **No recovery path:** Factions stuck at 1 territory have no way to recover
