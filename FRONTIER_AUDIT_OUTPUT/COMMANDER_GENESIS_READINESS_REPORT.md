# Commander Genesis Phase 6A — Implementation Readiness Report

**Status**: DESIGN ACCEPTED — Ready for Claude integration with conditions
**Review type**: Independent validation (read-only, no code changes)
**Documents reviewed**: FRONTIER_COMMANDER_GENESIS.md, COMMANDER_DNA_MATRIX.csv, COMMANDER_PROGRESSION.md, COMMANDER_GAMEPLAY_INTEGRATION.md, COMMANDER_ASA_ARCHITECTURE.md, COMMANDER_BALANCE_EXAMPLES.md, COMMANDER_IMPLEMENTATION_ROADMAP.md, COMMANDER_SECURITY_FOLLOWUP.md
**Codebase cross-checked**: shared/schema.ts, shared/economy-config.ts, shared/commander.ts, server/engine/battle/resolve.ts, server/engine/battle/profileAdapter.ts, server/engine/battle/tuning.ts, client/lib/battlePlanner.ts, server/services/chain/commander.ts

---

## 1. Executive Summary

The Commander Genesis design is **architecturally sound** and **well-balanced** (±10% max per trait, 17% max scenario spread, gameplay-earned only progression, NFT = identity only). The DNA math is linear and bounded. The progression curve is steep but serves as anti-runaway. The ASA architecture correctly uses ARC-3.

**Three critical compatibility gaps** must be resolved before implementation begins. Two known bugs (defenseBonus unused, client/server win-chance mismatch) should be fixed in the same integration cycle.

---

## 2. ARC-3 Metadata Standard — VERIFIED CORRECT

All design documents consistently use `"ARC-3"` — matching the codebase convention found in:
- `server/services/chain/commander.ts:67`: `assetURL: ...#arc3`
- `server/services/chain/land.ts:54`: `...#arc3`
- `server/services/chain/weapon.ts:58`: `...#arc3`
- `server/services/chain/commanderAsaLookup.ts:28`: `...#arc3`

**No "AR-3" error found.** The standard reference is correct. No change needed.

---

## 3. Critical Compatibility Gaps (Must Fix Before Implementation)

### Gap 1: Archetype/Tier Mismatch — BLOCKER

**Issue**: `CommanderTier` type (`shared/schema.ts:644`) is `"sentinel" | "phantom" | "reaper"`. `COMMANDER_INFO` (`shared/schema.ts:661`) only defines these three. The Genesis design introduces **architect** and **diplomat** as `origin_archetype` values (Genesis doc sections 5.4, 5.5; ASA Architecture section 3.1).

**Impact**: TypeScript will reject `architect`/`diplomat` as tier values. `COMMANDER_INFO["architect"]` is undefined at runtime.

**Required fix**: Either:
- (a) Add `"architect" | "diplomat"` to `CommanderTier` and `COMMANDER_INFO` with mint costs, attack/defense bonuses, special abilities (Rapid Build, Negotiate), and maxConcurrentAttacks; **or**
- (b) Keep `CommanderTier` as-is and add a separate `originArchetype` field to `CommanderAvatar` that is distinct from `tier`.

**Recommendation**: Option (a) — simpler, all five archetypes are first-class commander types.

**Mint cost data needed** (not in design docs): architect and diplomat ASCEND mint costs for test/prod. Existing: sentinel 10/50, phantom 25/150, reaper 50/400.

### Gap 2: DNA Budget Math Ambiguity — BLOCKER

**Issue**: All 10 traits start at 50 = 500 total points. Archetype biases (e.g., Sentinel: Leadership +15, Loyalty +15, Resilience +10, Aggression -10) have **net +30**, not zero. Applied naively from base 50s, this produces 530 points, exceeding the 500 budget.

**Evidence**: Balance Examples section 2 shows trait profiles summing to exactly 500 (e.g., Guardian: 50+70+30+75+45+60+50+40+55+65 = 500). But the bias descriptions in Genesis section 5 don't specify how to redistribute points to maintain the 500 cap.

**Required fix**: Define the exact bias application algorithm. Options:
- (a) Biases are relative deltas; player must reduce other traits to keep sum = 500 (player makes tradeoffs at genesis)
- (b) Biases are absolute target values; base 50 is just a starting reference
- (c) Biases sum to zero by design (e.g., Sentinel: LDR +15, LOY +15, RES +10, AGG -10, ENG -15, LOG -15 = 0)

**Recommendation**: Option (c) — biases must sum to zero so no Commander exceeds 500 points at genesis. The design docs' balance examples already demonstrate this is achievable.

### Gap 3: commanderBonus Stacking Ambiguity — BLOCKER

**Issue**: `resolve.ts` line 35 applies `commanderBonus` as a **flat addition** to `rawAttackerPower`. The Genesis design (Gameplay Integration section 3.5, Balance Examples section 9) says DNA modifiers stack **multiplicatively** with `commanderBonus`. It's ambiguous whether this means:
- (a) DNA modifier × (base power + commanderBonus) — multiplier on total
- (b) DNA modifier × commanderBonus — multiplier on bonus only
- (c) DNA modifier replaces commanderBonus

**Required fix**: Document exact stacking order in `resolve.ts`. Recommendation: option (a) — DNA modifier applies to total attacker power after commanderBonus is added, as a multiplicative final step. This preserves existing commanderBonus behavior while adding DNA scaling.

---

## 4. Known Bugs to Fix in Same Cycle

### Bug 4.1: defenseBonus Never Applied (P1 from AGENTS.md)

**Evidence**: `resolve.ts` lines 54-77 compute `rawDefenderPower` from defenseLevel, improvements, biome, orbital hazard. `CommanderAvatar.defenseBonus` (schema.ts:653) is **never read** in battle resolution.

**Fix**: Add defender's commanderBonus/defenseBonus to `rawDefenderPower` in resolve.ts.

### Bug 4.2: Client/Server Win-Chance Mismatch (P1 from AGENTS.md)

**Evidence**: Client `battlePlanner.ts:284` `projectWinChance` uses `attacker/(attacker+defender)*100` clamped 5-95. Server `resolve.ts` uses `resolveBattleFromPowers` with randFactor ±10% on powers. Different formulas → client preview ≠ server result.

**Fix**: Align client preview formula with server resolution, or clearly label client output as advisory estimate.

### Bug 4.3: Morale Penalty Inconsistency (from AGENTS.md)

**Evidence**: `tuning.ts:28` re-exports `MORALE_ATTACK_PENALTY` from `@shared/schema`. AGENTS.md notes tuning.ts=0.15 vs schema.ts=0.25 discrepancy. This affects battle resolution consistency.

**Fix**: Single source of truth for MORALE_ATTACK_PENALTY; ensure tuning.ts and schema.ts agree.

---

## 5. Dominant Strategy & Balance Analysis

### 5.1 No Runaway Progression — PASS

- XP curve: `floor(5000 * 1.18^(level-1))` — exponential, diminishing returns
- Level 30 cumulative: 16.3M XP; Level 50: 1.36B cumulative — very steep, anti-runaway
- Max 5 prestiges hard-capped
- DNA traits bounded [10, 90], ±10% modifier per trait

### 5.2 No Pay-to-Win — PASS

- Commander NFT (ASA) = identity only, zero on-chain stats
- All DNA, XP, specializations earned through gameplay only
- No ASCEND → DNA or ASCEND → XP conversion
- One active Commander at a time prevents commander hoarding
- Off-chain progression does not transfer with NFT (optional)

### 5.3 Commander Counters — PASS (Rock-Paper-Scissors)

| Commander | Counters | Is Countered By |
|-----------|----------|-----------------|
| Guardian (defense) | Builder | Conqueror |
| Shadow (stealth) | Guardian | Conqueror |
| Conqueror (offense) | Guardian | Builder |
| Builder (economy) | Conqueror | Shadow |
| Envoy (diplomacy) | Conqueror | Guardian |

### 5.4 Maximum Spread — PASS

Maximum scenario spread: 17% (Guardian defense vs Conqueror defense). Underlying game mechanics (terrain, defense level, troop count) still dominate outcomes. Well-bounded.

### 5.5 Potential Dominant Strategy — WATCH

**Conqueror + Military Doctrine**: High Aggression (80) + Siege Tactics (+5% siege damage) + Flanking (+10% win when outnumbering) could create a strong offensive Commander. Mitigated by: low Diplomacy (20) = worse trade fees, low Loyalty (30) = worse revolt resistance, low defense = vulnerable to Guardian counter.

**Builder + Civilian Leadership**: High Engineering (80) = -9% building cost, best terraformer. Mitigated by: low Aggression (25) = weak attacker, vulnerable to Conqueror raids.

Both are strong in their niche but have clear counters. Acceptable.

---

## 6. Security Assessment

### 6.1 Proxy Allowlist — GAP IDENTIFIED

**Issue**: Phase 5 proxy (`proxy_server.py` on port 5050) forwards **any** GET `/api/*` to port 5000, including:
- `/api/dev/tools/*` (admin: login, sign, grant, advance, finish-construction, enemy, reconcile, reset)
- `/api/actions/*` (write: mine, build, attack, collect, purchase)

**Required fix**: Replace wildcard with explicit allowlist:
```
/api/game/slim-state, /api/game/state, /api/game/parcel/*, /api/game/player/*,
/api/factions, /api/economics, /api/territory-map,
/api/intelligence/commander-answer, /api/intelligence/commander-briefing
```
All other paths → HTTP 403.

### 6.2 TestNet/LocalNet Identity — DOCUMENTED

Server reports `"network": "Algorand TestNet"` even when running locally (APP_ENV unset → defaults to testnet). Commander ASAs minted locally are actually on TestNet.

**Recommended fix**: Display network badge from `/api/economics` `network` field in Commander UI, not inferred from server config.

### 6.3 PII Exclusion — PASS

ASA metadata excludes: real name, email, IP, wallet transaction history, private messages, exact resource balances, precise territory locations. Only wallet address (public) + commander metadata on-chain. Design documents correctly enforce this.

### 6.4 DNA Bounds Enforcement — TO IMPLEMENT

DNA traits must be enforced [10, 90] at all times, client and server. Not yet implemented in codebase.

---

## 7. Implementation Readiness Checklist

| Item | Status | Notes |
|------|--------|-------|
| ARC-3 standard correct | ✅ PASS | Matches codebase convention |
| DNA formula linear & bounded | ✅ PASS | 0.90–1.10 range, verified |
| Progression curve exponential | ✅ PASS | Anti-runaway, verified |
| Pay-to-win protections | ✅ PASS | NFT=identity, gameplay-earned only |
| Commander counter balance | ✅ PASS | RPS matrix, 17% max spread |
| Archetype/tier compatibility | ❌ BLOCKER | architect/diplomat missing from CommanderTier |
| DNA budget (500 pts, net-zero bias) | ❌ BLOCKER | Bias application algorithm undefined |
| commanderBonus stacking order | ❌ BLOCKER | Ambiguous multiplicative vs flat |
| defenseBonus applied in battle | ❌ BUG | Known P1, unused in resolve.ts |
| Client/server win-chance align | ❌ BUG | Known P1, different formulas |
| Morale penalty single source | ❌ BUG | tuning.ts vs schema.ts discrepancy |
| Proxy allowlist correction | ❌ GAP | dev/tools and actions endpoints forwarded |
| Network identity badge | ❌ GAP | TestNet/LocalNet confusion |
| Acceptance test cases | ✅ DONE | 34 deterministic cases in COMMANDER_GENESIS_ACCEPTANCE_TESTS.md |

---

## 8. Acceptance Test Cases

**File**: `FRONTIER_AUDIT_OUTPUT/COMMANDER_GENESIS_ACCEPTANCE_TESTS.md`

34 deterministic, pure-function test cases across 14 categories (A–N):
- **A**: Schema & type compatibility (3 tests)
- **B**: DNA modifier formula (6 tests)
- **C**: DNA budget (5 tests)
- **D**: XP progression curve (7 tests)
- **E**: Mastery tier → DNA shift points (1 test)
- **F**: Specialization effects (4 tests)
- **G**: Combat integration with resolve.ts (4 tests)
- **H**: ASA metadata ARC-3 (4 tests)
- **I**: Pay-to-win protections (4 tests)
- **J**: Proxy allowlist security (3 + 7 pattern tests)
- **K**: Network identity (1 test)
- **L**: Memory system with decay (4 tests)
- **M**: End-to-end deterministic battle (2 tests)
- **N**: File inventory for implementation

All tests are runnable with vitest in isolation (no server, no browser, no blockchain). M tests require fixed randomSeed for determinism.

---

## 9. Recommendation to Claude

**Proceed with implementation, but resolve the 3 blockers first**:

1. Add `architect` and `diplomat` to `CommanderTier` and `COMMANDER_INFO` in `shared/schema.ts` (with mint costs, stats, special abilities).
2. Define net-zero archetype bias algorithm so DNA total stays at 500 at genesis.
3. Document commanderBonus + DNA modifier stacking order in `resolve.ts`.

**Then fix the 2 known bugs** (defenseBonus unused, client/server win-chance mismatch) in the same integration cycle.

**Then implement phases 1–5 of the roadmap** (schema, DNA engine, progression engine, memory system, gameplay effects) using the 34 acceptance tests as the verification gate.

**Estimated effort**: 10–14 weeks single developer, 5–7 weeks two developers (per roadmap).

---

## 10. Files Not to Modify (Read-Only Validation)

No application source files were modified during this review. All findings are documented in `FRONTIER_AUDIT_OUTPUT/`. The acceptance test file is new and read-only for implementation reference.