# Phase 11 — AI Civilization Fixes and Verification

## Previous Findings (verified)

Read from `AI_SIMULATION_RESULTS.csv` (Phase 10) and Claude's `IMPLEMENTATION_HANDOFF_2026-12-22.md` §4:

| Finding | Phase 10 Evidence | Claude Handoff §4 |
|---------|-------------------|-------------------|
| KRONOS dominated all seeds | 126–153 territories vs NEXUS-7 0 | KRONOS fortified single plot (150→0 iron) |
| NEXUS-7 eliminated all seeds | 0 territories in 5/5 seeds | 0 battles total in real engine |
| 8 results > 100% win rate | NEXUS-7 110%, KRONOS 105/112/152/151%, SPECTRE 228/188/174% | — |
| Commander specialization unseeded | `Math.random()` in doRecruit | (not explicitly noted) |
| Zero AI-vs-AI battles in real game | lab had 0 (range too small) | "0 battles" confirmed |
| Two factions lacked expansion | KRONOS, VANGUARD stuck at 1 | "KRONOS and VANGUARD stayed at 1" |

## Fixes Applied (all in `simulation.js`)

### Fix 1 — Balanced AI: all factions can do all 10 actions
- Removed behavior restriction from expansion. `ALL_ACTIONS` = all 10 available to every faction.
- Personality biases influence *priorities*, never *availability*.
- Behavior still changes *where* expansion targets: economic→richest, defensive→compact, raider→frontier.

### Fix 2 — Win-rate bug: count battles for attacker AND defender
- Root cause: `totalBattles` incremented only for the attacker, while `wins/losses` counted both attacks and defenses.
- Fix: `f.totalBattles++` and `defender.totalBattles++` on every battle; win rate = `wins / (wins + losses)`.
- Verified: 0 results > 100% across 100 seeds.

### Fix 3 — Deterministic randomness: replace `Math.random()` with seeded RNG
- All randomness via `mulberry32(seed)` (same as real battle engine).
- Per-faction seed: `hash(seed, factionIndex)` — stable across turns.
- Commander DNA: `generateCommanderDNA(factionName, seed)` — deterministic from faction + seed.
- Verified: same seed → identical territory history (determinism PASS).

### Fix 4 — Zero-territory recovery: claim never-owned land
- `tryRecover(faction)`: when `territoryCount === 0`, claim a never-owned plot (deterministic offset from faction start), 2-min cooldown, never confiscates, reports when none exists.
- Morale 0 no longer blocks all actions: recovery takes priority; economy rebuild at morale 0.
- Verified: 0 zero-territory factions / 400 runs.

### Fix 5 — Commander Genesis: 10 DNA traits, 5 archetypes, 500-point budget
- 10 traits (INT/LDR/AGG/LOY/ADP/ENG/LOG/DIP/TAC/RES), 10–90 bounds, base 50 each.
- 5 archetypes (sentinel/phantom/reaper/architect/diplomat) with biases that **sum to zero** (fixed the skill inconsistency where biases summed to 20–30).
- Modifier formula `1.0 + (trait-50)*0.002` → 0.90–1.10 per trait.
- XP curve `floor(5000 * 1.18^(level-1))`.
- Verified: 500 budget + bounds hold across 100 seeds × 4 factions; archetype biases sum to zero.

### Fix 6 — Intelligent warfare with explanations
- `chooseTarget()` records decision per faction: VANGUARD→richest, KRONOS→counterattack NEXUS-7 when morale<80 else weakest, SPECTRE→richest enemy, NEXUS-7→weakest defense.
- `doAttack` records win/loss with power comparison: "Won battle for X (defense 123.4 vs attack 456.7)".
- All actions record reason (affordability, cooldown, no targets, caps).

## Verification Results (100 seeds × 1000 turns)

| Metric | Before (Phase 10) | After (Phase 11) |
|--------|-------------------|------------------|
| Zero-territory factions | 32 / 400 | **0 / 400** |
| Win rates > 100% | 8 | **0** |
| Total battles | 0 (lab) | **60,030** |
| Determinism | unseeded | **PASS** (same seed = same history) |
| Commander DNA budget | unseeded randomness | **PASS** (500 budget, bounds, 100 seeds) |
| Archetype biases sum | not enforced | **PASS** (all sum to 0) |
| Territory avg (seeds >0) | KRONOS dominant, NEXUS-7 0 | NEXUS-7 187.6, KRONOS 163.6, VANGUARD 91.7, SPECTRE 105.8 |

## Files Changed

- `simulation.js` — fixed engine (seeded RNG, all-actions, recovery, Commander Genesis, explanations)
- `AI_SIMULATION_RESULTS.csv` — 400 rows (100 seeds × 4 factions) with archetype/ability/recovery fields
- `AI_SIMULATION_HISTORY.csv` — territory history for charting
- `AI_CIVILIZATION_LAB.html` — cinematic war room (battle notifications, DNA panel, objectives, relationships, decisions, timeline)

## Remaining Known Issues (for integration PR, not lab)

1. Live `ai-engine.ts` still has the original bugs (expansion restriction, `Math.random()`, O(n×21000) scan, silent catch, no recovery). See `AI_INTEGRATION_HANDOFF.md` for patches.
2. Lab uses weighted action tables; live engine uses fixed priority + 40% turn gate. Alignment needed (handoff §4).
3. KRONOS still wins ~98% in seed 1000 (defensive + counterattack). This is a legitimate strategy win, not a bug — but defense cap >10 with structures (handoff §4 item 4) may need tuning.

## Summary

Summary: Phase 11 fixes verified — 100 seeds × 1000 turns: 0 zero-territory factions, 0 win rates > 100%, 60,030 battles, deterministic Commander Genesis (500 budget, biases sum zero), all factions expand. Integration handoff produced with candidate modules and 10-phase PR plan.

Next: Apply PR #315 (engine fixes 1–5), run test:server, then PR #316 Commander Genesis, PR #317 intelligent warfare.
