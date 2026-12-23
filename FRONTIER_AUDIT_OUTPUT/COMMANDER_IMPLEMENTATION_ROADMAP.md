# FRONTIER — Commander Implementation Roadmap

**Design Document** | Phase 6A | Architecture Only | No Code Changes

---

## 1. Overview

This roadmap outlines the implementation sequence for Commander Genesis, ordered by dependency and risk. All work is additive — no existing code is modified, only extended.

**Total estimated effort**: 10–14 weeks for a single developer, 5–7 weeks for two developers.

---

## 2. Implementation Phases

### Phase 1: Schema and Data Foundation (Weeks 1–2)

**Goal**: Extend the data model to support Commander DNA, progression, and memory.

**Tasks**:
1. Extend `CommanderAvatar` interface in `shared/schema.ts` with DNA traits, level, XP, specialization fields
2. Create `CommanderDna` type with 10 trait fields (0–100 each)
3. Create `CommanderProgression` type with level, XP, mastery tier, specialization points
4. Create `CommanderMemory` type with event records
5. Create `CommanderHistory` type with battle/territory/milestone records
6. Add Zod validation schemas for all new types
7. Add migration script for existing CommanderAvatar data (backfill defaults)

**Dependencies**: None (pure schema additions)

**Existing Frontier equivalents**: `CommanderAvatar` (schema.ts:648), `COMMANDER_INFO` (schema.ts:661)

**Integration risks**:
- **Low**: Schema additions are backward-compatible
- Existing CommanderAvatar data needs default DNA values (50 per trait)
- Must not break existing NFT mint/deliver flow

**Deliverable**: Updated `shared/schema.ts` with Commander DNA and progression types

---

### Phase 2: DNA Calculation Engine (Weeks 2–3)

**Goal**: Pure, testable functions for DNA modifiers and trait calculations.

**Tasks**:
1. Implement `calculateDnaModifier(trait: number): number` — the `1.0 + (trait-50)*0.002` formula
2. Implement `calculateDnaPointCost(current, target): number` — DNA shift cost
3. Implement `validateDnaBounds(trait: number): boolean` — enforce 10–90 range
4. Implement `calculateDnaShiftCost(points: number): number` — ASCEND cost for DNA shifts
5. Write unit tests for all DNA functions (100% coverage target)

**Dependencies**: Phase 1 (schema types)

**Existing Frontier equivalents**: `calculateDnaModifier` — no existing equivalent; new pure function

**Integration risks**:
- **Low**: Pure functions, no side effects
- Must ensure consistent modifier calculation across client and server

**Deliverable**: `server/lib/commander-dna.ts` (or client equivalent) with pure DNA functions + unit tests

---

### Phase 3: Progression Engine (Weeks 3–4)

**Goal**: XP calculation, level determination, mastery tier progression.

**Tasks**:
1. Implement `calculateLevel(xp: number): number` — exponential XP curve
2. Implement `calculateXpForLevel(level: number): number` — XP required for next level
3. Implement `calculateMasteryTier(xp: number): string` — Novice/Veteran/Elite/Legendary/Mythic
4. Implement `calculatePrestigeEligibility(level, prestigeCount): boolean` — level 50+ required
5. Implement `applySpecialization(branch, level, context): multiplier` — specialization effects
6. Write unit tests for all progression functions

**Dependencies**: Phase 1 (schema types), Phase 2 (DNA functions for level-based DNA shifts)

**Existing Frontier equivalents**: `evaluateCommander` in `client/lib/battlePlanner.ts` — existing commander evaluation, extends it

**Integration risks**:
- **Medium**: XP curve must be identical on client and server to prevent desync
- Server is authoritative; client predicts

**Deliverable**: `server/lib/commander-progression.ts` with pure progression functions + unit tests

---

### Phase 4: Commander Memory System (Weeks 4–5)

**Goal**: Event recording and memory-based recommendation influence.

**Tasks**:
1. Create `CommanderMemory` store (DB table or JSON column on players)
2. Implement `recordCommanderEvent(commanderId, eventType, data, ts)` — record battles, territory changes, decisions
3. Implement `getCommanderMemory(commanderId, eventType, since): Memory[]` — retrieve memories
4. Implement `calculateMemoryInfluence(memoryType, context): modifier` — how memories affect recommendations
5. Implement memory decay (half-lives per memory type)
6. Write unit tests for memory recording and decay

**Dependencies**: Phase 1 (CommanderMemory type)

**Existing Frontier equivalents**: `worldEvents.ts` — existing event types including `commander_deployed`, `commander_minted`

**Integration risks**:
- **Medium**: Memory storage growth over time — need pruning strategy (old events archived)
- Memory influence must be deterministic (same input = same output)

**Deliverable**: `server/lib/commander-memory.ts` + DB schema for CommanderMemory

---

### Phase 5: Gameplay Effect Multipliers (Weeks 5–7)

**Goal**: Apply Commander DNA and progression effects to gameplay systems.

**Tasks**:
1. Mining: Apply DNA modifiers to `mineResources()` yield calculation
2. Construction: Apply DNA modifiers to `build()` cost and time
3. Terraforming: Apply DNA modifiers to `payAndTerraform()` cost and time
4. Combat: Apply DNA modifiers to `resolve.ts` battle calculation (multiplicative with commanderBonus)
5. Defense: Apply DNA modifiers to defense level calculations
6. Trade: Apply DNA modifiers to trade fee calculations
7. Subplots: Apply DNA modifiers to subplot influence and archetype unlock

**Dependencies**: Phase 2 (DNA functions), Phase 3 (progression functions)

**Existing Frontier equivalents**: `mineResources` (db.ts:791), `build` (territory service), `resolve.ts`, `payAndTerraform` (parcelSystem.ts)

**Integration risks**:
- **High**: Modifying battle resolution (`resolve.ts`) requires extreme care — must remain deterministic
- **Medium**: Each gameplay system has different call patterns — need consistent modifier application pattern
- All effects must be server-authoritative; client predicts but server validates

**Deliverable**: Modified gameplay functions with Commander effect parameters (optional, defaults to 1.0)

---

### Phase 6: Tactical AI Terminal Integration (Weeks 7–8)

**Goal**: Connect Commander DNA and memory to the existing Terminal interface.

**Tasks**:
1. Extend `CommanderContext` (shared/commander.ts:87) with DNA traits and memory context
2. Extend `CommanderReply` (shared/commander.ts:105) with reasoning trace
3. Add Commander-specific questions: "How do you feel about this territory?", "What have we learned?", "Who is our greatest rival?"
4. Implement memory-influenced answers (deterministic, rule-based)
5. Ensure generated text never overrides game rules (flavor only)
6. Write unit tests for all Commander answers

**Dependencies**: Phase 4 (memory system), Phase 2 (DNA functions)

**Existing Frontier equivalents**: `commanderAnswers.ts` — 6 existing questions, `commander.ts` — CommanderContext/CommanderReply

**Integration risks**:
- **Low**: Additive to existing Terminal interface
- **Medium**: Must ensure LLM or generative text (if added later) cannot override rules

**Deliverable**: Extended `commanderAnswers.ts` with DNA-aware, memory-influenced responses

---

### Phase 7: Commander Progression UI (Weeks 8–9)

**Goal**: Player-facing Commander progression screens.

**Tasks**:
1. Commander DNA visualization (radar chart of 10 traits)
2. Progression tracker (XP bar, level, mastery tier)
3. Specialization tree UI (3 branches, point allocation)
4. Commander history panel (battles, territories, milestones)
5. Prestige eligibility and confirmation dialog
6. DNA shift interface (spend points to adjust traits)

**Dependencies**: Phase 1–5 (all backend systems)

**Existing Frontier equivalents**: `client/src/components/game/CommanderPanel.tsx` — existing Commander panel

**Integration risks**:
- **Low**: UI-only, reads from existing API
- Must show simulated data as simulated when API unavailable

**Deliverable**: React components for Commander progression UI

---

### Phase 8: Commander NFT ASA Metadata (Weeks 9–10)

**Goal**: Update Commander NFT metadata to include genesis DNA and archetype.

**Tasks**:
1. Update ASA metadata schema to include DNA traits and archetype (immutable origin)
2. Update `mintCommanderNft()` to bake genesis DNA into metadata
3. Ensure metadata URL pattern remains ARC-3 compliant
4. Verify metadata immutability (DNA never changes on-chain)
5. Test metadata retrieval via indexer

**Dependencies**: Phase 1 (DNA types), ASA minting service (`server/services/chain/commander.ts`)

**Existing Frontier equivalents**: `mintCommanderNft` (commander.ts:44), ASCEND metadata proxy

**Integration risks**:
- **Low**: Metadata is additive, doesn't change minting flow
- ASA metadata is immutable — DNA values in metadata are genesis only

**Deliverable**: Updated ASA metadata with genesis DNA and archetype

---

### Phase 9: Commander Transfer and History (Weeks 10–11)

**Goal**: Handle Commander NFT transfer with optional off-chain state transfer.

**Tasks**:
1. Implement transfer option: accept off-chain state vs. start fresh
2. Record transfer in CommanderHistory (retained after transfer)
3. Exclude PII from transfer data
4. Verify ownership after transfer (DB owner == ASA owner)
5. Handle transfer on MainNet (freely tradeable) vs TestNet (admin-controlled)

**Dependencies**: Phase 7 (UI), ASA architecture (Phase 8)

**Existing Frontier equivalents**: `transferCommanderNft` (commander.ts:113), `attemptCommanderDelivery` (routes.ts)

**Integration risks**:
- **Medium**: Transfer logic must handle off-chain state correctly
- PII exclusion must be strictly enforced

**Deliverable**: Transfer logic with off-chain state option

---

### Phase 10: Testing, Polish, and Balance Tuning (Weeks 11–12+)

**Goal**: Comprehensive testing and balance validation.

**Tasks**:
1. Integration tests for all gameplay systems with Commander effects
2. Load testing for Commander memory storage growth
3. Balance tuning based on DNA spread analysis (±10% max per trait)
4. Security audit: verify no PII on-chain, no pay-to-win paths
5. Documentation updates for players

**Dependencies**: All previous phases

**Integration risks**:
- **Medium**: Balance tuning requires playtesting data
- Security audit must verify proxy allowlist (see below)

**Deliverable**: Test suite, balance report, security audit

---

## 3. Dependency Graph

```
Phase 1 (Schema) ──┬──→ Phase 2 (DNA Engine) ──┬──→ Phase 3 (Progression) ──┬──→ Phase 4 (Memory)
                   │                          │                          │
                   └──────────────────────────┴──────────────────────────┴──→ Phase 5 (Gameplay Effects)
                                                                              │
                                                                              └──→ Phase 6 (Terminal Integration)
                                                                                       │
                                                                              Phase 7 (UI) ←┐
                                                                                       │    │
                                                                              Phase 8 (ASA) ┘
                                                                                       │
                                                                              Phase 9 (Transfer)
                                                                                       │
                                                                              Phase 10 (Testing/Polish)
```

---

## 4. Risks and Mitigations

| Risk | Severity | Mitigation |
|------|----------|------------|
| Battle resolution non-determinism | High | Commander effects applied BEFORE resolve.ts, resolve.ts remains pure |
| XP curve desync (client vs server) | Medium | Server authoritative, client predicts, server corrects |
| Memory storage growth | Medium | Prune events older than 1 year, archive to cold storage |
| DNA modifier inconsistency | Low | Single shared calculation function, used by all systems |
| Pay-to-win via DNA purchase | Low | DNA only shifts via gameplay XP, never purchasable |
| PII on-chain | Low | ASA metadata excludes all PII, only wallet address + commander metadata |
| Proxy allowlist gap | Medium | Phase 5 proxy must use explicit allowlist (see security follow-up) |
| TestNet/LocalNet identity confusion | Medium | Display network badge based on actual chain, not server config |

---

## 5. Security Follow-Up Items

### 5.1 Proxy Allowlist Correction

The Phase 5 proxy forwards ANY GET `/api/*` request to port 5000, including:
- `/api/dev/tools/*` (administrative endpoints — login, sign, grant, advance, finish-construction, enemy, reconcile, reset)
- `/api/actions/*` (write endpoints — mine, build, attack, collect, purchase)

**Required fix**: Replace wildcard forwarding with explicit allowlist:

```
/api/game/slim-state
/api/game/state
/api/game/parcel/*
/api/game/player/*
/api/factions
/api/economics
/api/territory-map
/api/intelligence/commander-answer
/api/intelligence/commander-briefing
```

All other paths return 403 or 501.

### 5.2 LocalNet/TestNet Identity Discrepancy

The Frontier server reports `"network": "Algorand TestNet"` in `/api/economics` even when running locally. Root cause: `APP_ENV` is unset → `appEnv()` returns null → network defaults to testnet.

**Impact**: Commander ASAs minted in local development are actually on TestNet. Players should see a network badge showing "TestNet" or "MainNet" based on actual chain, not server configuration.

**Recommendation**: Add network identity display to Commander UI showing actual ASA network.

---

## 6. File Inventory

| File | Purpose |
|------|---------|
| `COMMANDER_IMPLEMENTATION_ROADMAP.md` | This document |
| `FRONTIER_COMMANDER_GENESIS.md` | Core design principles |
| `COMMANDER_DNA_MATRIX.csv` | DNA trait matrix |
| `COMMANDER_PROGRESSION.md` | XP, mastery, prestige |
| `COMMANDER_ASA_ARCHITECTURE.md` | Algorand ASA integration |
| `COMMANDER_GAMEPLAY_INTEGRATION.md` | Gameplay effects |
| `COMMANDER_BALANCE_EXAMPLES.md` | Numerical examples |

---

## 7. Definition of Done

- [ ] CommanderAvatar schema extended with DNA and progression fields
- [ ] DNA calculation engine (100% unit test coverage)
- [ ] Progression engine (100% unit test coverage)
- [ ] Commander memory system with decay
- [ ] Gameplay effects applied to mining, construction, terraforming, combat, defense, trade, subplots
- [ ] Tactical AI Terminal integration with DNA-aware responses
- [ ] Commander progression UI (DNA radar, XP bar, specialization tree, history)
- [ ] ASA metadata updated with genesis DNA and archetype
- [ ] Transfer logic with off-chain state option
- [ ] Proxy allowlist corrected (no dev/action endpoints forwarded)
- [ ] Network identity badge displayed in Commander UI
- [ ] Security audit: no PII on-chain, no pay-to-win paths
