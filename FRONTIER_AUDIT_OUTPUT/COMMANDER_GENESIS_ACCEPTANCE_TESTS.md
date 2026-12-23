# Commander Genesis — Deterministic Acceptance Test Cases

**Source**: Phase 6A design documents (FRONTIER_AUDIT_OUTPUT/)
**Target**: Claude's implementation of Commander Genesis integration
**Method**: All functions pure, deterministic, testable in isolation. No server, no browser, no blockchain.
**Run order**: Schema → DNA → Progression → Gameplay → ASA → Security

---

## A. Schema & Type Compatibility

### A1. CommanderTier includes all five archetypes
- **Given**: `shared/schema.ts` `CommanderTier` type
- **When**: Type is `"sentinel" | "phantom" | "reaper" | "architect" | "diplomat"`
- **Then**: Type check passes; `architect` and `diplomat` are valid tier values
- **Fail condition**: `architect` or `diplomat` rejected by TypeScript

### A2. COMMANDER_INFO defines all five tiers
- **Given**: `COMMANDER_INFO` record in `shared/schema.ts`
- **When**: All five tiers have entries with `name`, `mintCostAscend`, `baseAttackBonus`, `baseDefenseBonus`, `specialAbility`, `imageKey`, `maxConcurrentAttacks`
- **Then**: No undefined tier access at runtime
- **Fail condition**: `COMMANDER_INFO["architect"]` or `COMMANDER_INFO["diplomat"]` is undefined

### A3. CommanderAvatar extended with DNA and progression fields
- **Given**: `CommanderAvatar` interface
- **When**: Interface includes `dnaTraits` (10 traits, 0-100 each), `experience` (number), `level` (number), `masteryTier` (string), `specializations` (object), `lockedUntil` (number | undefined)
- **Then**: Type check passes; existing `CommanderAvatar` data backfills with defaults (DNA = 50 each, XP = 0, level = 1)
- **Fail condition**: Existing CommanderAvatar objects without new fields cause type errors

---

## B. DNA Modifier Formula (Pure Function)

### B1. Modifier at trait 10 = 0.90
- **Given**: `calculateDnaModifier(10)`
- **Then**: Returns exactly `0.90`
- **Formula**: `1.0 + (trait - 50) * 0.002`

### B2. Modifier at trait 50 = 1.00
- **Given**: `calculateDnaModifier(50)`
- **Then**: Returns exactly `1.00`

### B3. Modifier at trait 90 = 1.10
- **Given**: `calculateDnaModifier(90)`
- **Then**: Returns exactly `1.10`

### B4. Modifier at trait 55 = 1.01
- **Given**: `calculateDnaModifier(55)`
- **Then**: Returns exactly `1.01`

### B5. Linear progression (no exponential)
- **Given**: `calculateDnaModifier(20)`, `calculateDnaModifier(30)`, `calculateDnaModifier(40)`
- **Then**: Returns `0.94`, `0.96`, `0.98` respectively (each +0.02 per 10 points)
- **Fail condition**: Any non-linear jump between adjacent 10-point intervals

### B6. Trait bounds enforced
- **Given**: `validateDnaBounds(9)` and `validateDnaBounds(91)`
- **Then**: Both return `false`
- **Given**: `validateDnaBounds(10)` and `validateDnaBounds(90)` and `validateDnaBounds(50)`
- **Then**: All return `true`

---

## C. DNA Budget (500 points, 10 traits)

### C1. Genesis total = 500
- **Given**: 10 DNA traits each at default 50
- **Then**: Sum = 500

### C2. Archetype bias net change = 0
- **Given**: Sentinel bias (LDR +15, LOY +15, RES +10, AGG -10)
- **When**: Applied from base 50s with compensatory reductions elsewhere
- **Then**: Final trait sum = 500 (no net point creation)
- **Fail condition**: Bias application produces total ≠ 500

### C3. No trait below 10 or above 90 after bias
- **Given**: Any archetype bias applied to base 50s
- **Then**: All traits within [10, 90]
- **Fail condition**: Conqueror Aggression = 50 + 20 = 70 (OK), but if bias were +50 it would be 100 (fail)

### C4. DNA shift cost: 1 point = 1 trait point
- **Given**: `calculateDnaShiftCost(1 trait point)`
- **Then**: Cost = 1 ASCEND (or defined currency unit)
- **Given**: `calculateDnaShiftCost(5 trait points)`
- **Then**: Cost = 5

### C5. Max shift per trait per operation = ±2
- **Given**: Attempt to shift trait by +3 in one operation
- **Then**: Rejected; max allowed is ±2

---

## D. Progression (XP Curve)

### D1. XP for level 2 = 5,000
- **Given**: `calculateXpForLevel(2)`
- **Then**: Returns `5000`
- **Formula**: `floor(5000 * 1.18^(level-1))`

### D2. XP for level 3 = 5,900
- **Given**: `calculateXpForLevel(3)`
- **Then**: Returns `5900` (5000 * 1.18 = 5900)

### D3. XP for level 10 = 21,848
- **Given**: `calculateXpForLevel(10)`
- **Then**: Returns `21848` (floor(5000 * 1.18^9))

### D4. Level from XP = 0 → level 1
- **Given**: `calculateLevel(0)`
- **Then**: Returns `1`

### D5. Level from XP = 4,999 → level 1
- **Given**: `calculateLevel(4999)`
- **Then**: Returns `1`

### D6. Level from XP = 5,000 → level 2
- **Given**: `calculateLevel(5000)`
- **Then**: Returns `2`

### D7. Mastery tier thresholds
| XP | Expected Tier |
|----|-------------|
| 0 | Novice |
| 4,999 | Novice |
| 5,000 | Veteran |
| 19,999 | Veteran |
| 20,000 | Elite |
| 49,999 | Elite |
| 50,000 | Legendary |
| 99,999 | Legendary |
| 100,000 | Mythic |

---

## E. Mastery Tier → DNA Shift Points

| Tier | DNA Shift Points |
|------|-----------------|
| Novice | 0 |
| Veteran | 2 |
| Elite | 5 |
| Legendary | 10 |
| Mythic | 15 |

- **Given**: `getDnaShiftPoints("Veteran")`
- **Then**: Returns `2`

---

## F. Specialization Effects

### F1. Military Doctrine Level 1: +5% siege damage
- **Given**: `applySpecialization("military", 1, { siegeDamage: 100 })`
- **Then**: Returns `105`

### F2. Civilian Leadership Level 1: -5% building cost
- **Given**: `applySpecialization("civilian", 1, { buildingCost: 100 })`
- **Then**: Returns `95`

### F3. Operations Level 3: -20% Commander lock time
- **Given**: `applySpecialization("operations", 3, { lockTimeMs: 12 * 60 * 60 * 1000 })`
- **Then**: Returns `9.6 * 60 * 60 * 1000` (20% reduction)

### F4. Operations Level 5: +1 max concurrent attack
- **Given**: Base `maxConcurrentAttacks` from COMMANDER_INFO (e.g., Sentinel = 1)
- **When**: Operations specialization level 5 active
- **Then**: Effective max = base + 1

---

## G. Combat Integration (resolve.ts compatibility)

### G1. commanderBonus already applied as flat addition
- **Given**: `resolveBattle` input with `commanderBonus = 30` (Reaper attackBonus)
- **Then**: `rawAttackerPower` includes `+ 30` (resolve.ts line 35)
- **Note**: This is existing behavior; Genesis DNA modifiers must stack ON TOP, not replace

### G2. defenseBonus NOT applied (known bug to fix)
- **Given**: `resolveBattle` input with defender having `defenseBonus = 10`
- **Then**: Defender power does NOT include defenseBonus (resolve.ts lines 54-77)
- **Fix needed**: Apply defender commanderBonus / defenseBonus to `rawDefenderPower`

### G3. DNA modifier stacks multiplicatively with existing commanderBonus
- **Given**: Base attacker power = 100, commanderBonus = 30, DNA Aggression modifier = 1.08 (trait 90)
- **When**: DNA modifier applied to total attacker power after commanderBonus
- **Then**: Final attacker power = (100 + 30) * 1.08 = 140.4
- **Fail condition**: DNA modifier replaces commanderBonus instead of stacking

### G4. Client/Server win-chance mismatch (known issue)
- **Given**: attackerPower = 130, defenderPower = 100
- **Client**: `projectWinChance` = 130/(130+100)*100 = 56.5%, clamped 5-95
- **Server**: `resolveBattle` with randFactor ±10% → variable result
- **Then**: Client preview and server result may differ by up to ~10%
- **Fix needed**: Align client preview formula with server resolution, or clearly label client as advisory

---

## H. ASA Metadata (ARC-3 Standard)

### H1. Standard field is "arc3" (not "AR-3")
- **Given**: ASA metadata JSON
- **Then**: `"standard": "arc3"` exactly
- **Fail condition**: `"standard": "AR-3"` or `"standard": "arc-3"`

### H2. Metadata URL ends with `#arc3`
- **Given**: `assetURL` in mint transaction
- **Then**: URL matches pattern `.../nft/metadata/commander/{id}#arc3`
- **Existing code**: `server/services/chain/commander.ts:67` already correct

### H3. Immutable origin fields in metadata
- **Given**: Commander metadata attributes
- **Then**: `commander_id`, `tier`, `origin_archetype`, `origin_dna`, `minted_at`, `minted_by`, `original_owner`, `network` all present and marked immutable
- **Fail condition**: Any origin field mutable after mint

### H4. No PII in metadata
- **Given**: ASA metadata attributes
- **Then**: No real name, email, IP, wallet transaction history, private messages, exact resource balances, or precise territory locations
- **Allowed**: Algorand wallet address (public by nature)

---

## I. Pay-to-Win Protections

### I1. DNA traits not purchasable with ASCEND
- **Given**: Any attempt to buy DNA trait points with ASCEND
- **Then**: Rejected; DNA shifts only via gameplay XP and mastery tier points
- **Fail condition**: ASCEND → DNA conversion path exists

### I2. XP not purchasable with real money
- **Given**: Any attempt to buy XP with ASCEND or real currency
- **Then**: Rejected; XP earned only through gameplay actions (battles, buildings, terraforming, milestones)

### I3. One active Commander at a time
- **Given**: Player has multiple commanders in `players.commanders[]`
- **Then**: Only one commander (activeCommanderIndex) gains experience from actions
- **Fail condition**: Multiple commanders simultaneously earning XP from same action

### I4. NFT grants identity only, no stats
- **Given**: Commander NFT (ASA) ownership
- **Then**: ASA conveys ownership identity; all stats (DNA, level, specialization) are off-chain and gameplay-earned
- **Fail condition**: ASA metadata directly grants attack/defense bonuses

---

## J. Security: Proxy Allowlist

### J1. GET only through proxy
- **Given**: POST/PUT/DELETE/HEAD/OPTIONS request to proxy
- **Then**: Returns HTTP 501

### J2. Allowlist endpoints only
- **Given**: GET request to `/api/dev/tools/login`
- **Then**: Returns HTTP 403 (not forwarded to port 5000)
- **Given**: GET request to `/api/actions/mine`
- **Then**: Returns HTTP 403 (not forwarded to port 5000)
- **Given**: GET request to `/api/game/slim-state`
- **Then**: Forwarded to port 5000 (200 expected)

### J3. Blocked endpoint patterns
| Pattern | Expected |
|---------|----------|
| `/api/dev/tools/*` | 403 |
| `/api/actions/*` | 403 |
| `/api/auth/*` | 403 |
| `/api/nft/*` | 403 |
| `/api/waitlist/*` | 403 |
| `/api/blockchain/*` | 403 |
| `/faction/*` | 403 |
| `/nft/metadata/*` | 403 |

---

## K. Network Identity

### K1. Network badge shows actual chain, not server config
- **Given**: `/api/economics` returns `"network": "Algorand TestNet"`
- **When**: Server running locally with APP_ENV unset
- **Then**: Commander UI displays "TestNet" badge, not "LocalNet"
- **Fail condition**: UI infers network from server environment rather than API response

---

## L. Memory System

### L1. Battle memory half-life = 90 days
- **Given**: Battle memory recorded at time T
- **When**: Querying influence at T + 90 days
- **Then**: Influence reduced by 50% (half-life)

### L2. Territory loss memory half-life = 180 days
- **Given**: Territory loss memory recorded at time T
- **When**: Querying influence at T + 180 days
- **Then**: Influence reduced by 50%

### L3. Civilization milestones are permanent
- **Given**: Milestone recorded
- **Then**: Influence never decays (half-life = infinity)

### L4. Memory influence is deterministic
- **Given**: Same memory type, same context, same time delta
- **Then**: Same influence modifier every time (no randomness)

---

## M. End-to-End Deterministic Scenario

### M1. Full battle with Commander DNA (server-authoritative)
- **Given**: Attacker: Conqueror tier, AGG=80, commanderBonus=30, troops=10, iron=100, fuel=100
- **Given**: Defender: defenseLevel=3, biome=mountain (mod=1.4), improvements: turret level 2
- **Given**: DNA Aggression modifier = 1.0 + (80-50)*0.002 = 1.06
- **Given**: randomSeed fixed (mulberry32 deterministic)
- **Then**: `resolveBattle` produces identical result on every call with same input
- **Then**: Attacker power includes commanderBonus (flat +30) multiplied by DNA modifier (1.06)
- **Fail condition**: Result varies between calls with same seed

### M2. DNA modifier bounds in combat
- **Given**: Trait at 10 (modifier 0.90) and 90 (modifier 1.10)
- **Then**: Combat power never exceeds ±10% swing from DNA alone
- **Fail condition**: DNA modifier outside [0.90, 1.10] applied to combat

---

## N. File Inventory for Implementation

| File | Action | Status |
|------|--------|--------|
| `shared/schema.ts` | Extend CommanderTier, COMMANDER_INFO, CommanderAvatar | To do |
| `shared/economy-config.ts` | Add architect/diplomat mint costs | To do |
| `server/lib/commander-dna.ts` | New: DNA calculation engine | To do |
| `server/lib/commander-progression.ts` | New: XP/level/mastery engine | To do |
| `server/lib/commander-memory.ts` | New: Memory store + decay | To do |
| `server/engine/battle/resolve.ts` | Apply defenseBonus; stack DNA modifiers | To do |
| `server/services/chain/commander.ts` | Update ASA metadata with genesis DNA | To do |
| `server/routes.ts` | Commander data endpoints | To do |
| `client/lib/battlePlanner.ts` | Align win-chance preview with server | To do |
| `client/src/components/game/CommanderPanel.tsx` | DNA UI, progression display | To do |

---

**Test execution**: All A–L tests are pure function tests, runnable with vitest in isolation. M tests require server battle engine but use fixed randomSeed for determinism.

**Total test cases**: 34 (A:3, B:6, C:5, D:7, E:1, F:4, G:4, H:4, I:4, J:3+7, K:1, L:4, M:2)