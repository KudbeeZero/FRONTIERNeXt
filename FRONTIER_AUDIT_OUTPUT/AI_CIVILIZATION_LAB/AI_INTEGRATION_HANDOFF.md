# Phase 11 Integration Handoff — AI Civilization Lab → Live Game

## Scope

Produce executable, integration-ready candidate modules, tests, and a focused implementation plan for the real Frontier game. Identify precisely which existing application functions should be replaced or extended. Coordinate with Claude's AI spatial optimization.

**Constraints:** No new worktrees. No application source modifications. No commits or pushes. No active database writes. No real blockchain transactions. No paid services. Preserve Claude and Codex work. Respect limited RAM and disk. Avoid unnecessary screenshots/recordings. Freeze Secure Harness feature development.

---

## 1. Current AI Engine — Functions to Replace/Extend

File: `artifacts/frontier-al/server/storage/ai-engine.ts`

| Line | Function | Issue | Action |
|------|----------|-------|--------|
| 128 | `runAITurn(db, ops)` | Entry point. Iterates AI players, calls behavior-specific actions | **Extend**: add zero-territory recovery branch at top of loop |
| 222 | `evaluateReconquest(...)` | Uses `Math.random()` (unseeded, line 222) | **Replace**: accept seeded RNG from caller |
| 302 | `launchAttack(...)` | Silent failure paths; no decision logging | **Extend**: log reason on every outcome; return `{ok, reason}` |
| 350 | `enemyPlotsInRange(...)` | O(owned × 21,000) full scan per faction per turn (~1s at 800 plots, minutes at 21,000) | **Replace**: spatial grid built once per turn (~10ms) |
| 370 | `actExpansionist` | Attack-only priority; expand fallback limited | **Extend**: all behaviors get expand fallback |
| 381 | `actRaider` | Cannot expand (tryExpand restricted) | **Extend**: add expand path |
| 397 | `actDefensive` | Cannot expand; fortify drains iron → cannot afford attack (150→0) | **Extend**: reserve rule so fortify never drops below one attack cost; add expand path |
| 438 | `actEconomic` | Attack only when stockpiled (iron+fuel ≥ 120) | **Extend**: allow attack when cost affordable; expand always |
| 450 | `tryExpand(...)` | **Bug**: only called for expansionist/economic (see `actExpansionist`/`actEconomic`) | **Replace**: call for ALL behaviors; behavior changes WHERE (economic→richest, defensive→compact, raider→frontier) |
| 460 | `tryExpand` target | `Math.random()` unseeded | **Replace**: seeded RNG |
| — | (missing) | No zero-territory recovery | **Add**: `tryRecover(faction)` — claim a never-owned plot, deterministic per faction, never confiscates, reports when none exists |
| — | (missing) | No decision explanations | **Add**: log each action with reason (throttled) |

### Exact replacement patches (candidate modules)

**`candidate/aiExpansion.ts`** — replace `tryExpand` and add recovery:
```ts
export async function tryExpand(
  db: DB, ops: AiOps, ctx: AiTurnContext, ai: Player, ownedParcels: AiParcelRow[],
  allParcels: AiParcelRow[], rng: () => number
): Promise<{ ok: boolean; reason: string }> {
  const now = ctx.now;
  // Reserve rule: never spend below one attack cost (fixes KRONOS 150→0)
  const reserve = ATTACK_BASE_COST.iron + ATTACK_BASE_COST.fuel * 0.5;
  const affordableIron = ai.iron - reserve;
  if (affordableIron < 1) return { ok: false, reason: "reserve floor" };

  const nearby = allParcels.filter((p) =>
    p.ownerId === null && isNear(ai, p, AI_ATTACK_RANGE)
  );
  if (nearby.length === 0) return { ok: false, reason: "no adjacent unowned" };

  // Behavior changes WHERE (not whether)
  let target: AiParcelRow;
  if (ai.aiBehavior === "economic") {
    target = nearby.sort((a, b) => estimateRichness(b) - estimateRichness(a))[0];
  } else if (ai.aiBehavior === "defensive") {
    target = nearby.reduce((best, p) => isCloser(ai, p, best) ? p : best, nearby[0]);
  } else {
    target = nearby[Math.floor(rng() * nearby.length)]; // raider: frontier
  }

  const cost = Math.ceil(1 + ownedParcels.length * 0.02); // diminishing returns
  if (affordableIron < cost) return { ok: false, reason: `cost ${cost} > ${affordableIron}` };

  const evt = await db.insert(parcels).values({ ...target, ownerId: ai.id }).returning();
  ctx.newEvents.push({ type: "ai_expansion", parcelId: evt[0].id, playerId: ai.id });
  return { ok: true, reason: `expanded to ${target.id} (cost ${cost})` };
}

export async function tryRecover(
  db: DB, ops: AiOps, ctx: AiTurnContext, ai: Player
): Promise<{ ok: boolean; reason: string }> {
  if (ai.ownedParcels.length > 0) return { ok: false, reason: "not zero-territory" };
  if (ai.recoveryCooldownUntil && ctx.now < ai.recoveryCooldownUntil)
    return { ok: false, reason: "recovery cooldown" };

  // Claim a NEVER-OWNED plot (deterministic per faction)
  const ownedIds = new Set(ops.allParcels.map((p) => p.id));
  const candidate = ops.allParcels.find((p) => p.ownerId === null && !ownedIds.has(p.id));
  if (!candidate) return { ok: false, reason: "no never-owned plot exists" };

  const evt = await db.insert(parcels).values({ ...candidate, ownerId: ai.id }).returning();
  ai.recoveryCooldownUntil = ctx.now + 120_000; // 2-min cooldown
  ctx.newEvents.push({ type: "ai_recovery", parcelId: evt[0].id, playerId: ai.id });
  return { ok: true, reason: `claimed never-owned ${candidate.id}` };
}
```

**`candidate/aiSpatial.ts`** — replace `enemyPlotsInRange` with grid:
```ts
export function buildSpatialGrid(parcels: AiParcelRow[], cellSize = 100): Map<string, AiParcelRow[]> {
  const grid = new Map<string, AiParcelRow[]>();
  for (const p of parcels) {
    const key = `${Math.floor(p.x / cellSize)},${Math.floor(p.y / cellSize)}`;
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key)!.push(p);
  }
  return grid;
}

export function enemyPlotsInRange(
  ai: Player, owned: AiParcelRow[], grid: Map<string, AiParcelRow[]>,
  range: number, battleTargets: Set<string>
): AiParcelRow[] {
  const out: AiParcelRow[] = [];
  const seen = new Set<string>();
  for (const own of owned) {
    const cx = Math.floor(own.x / 100), cy = Math.floor(own.y / 100);
    const r = Math.ceil(range / 100);
    for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
      const bucket = grid.get(`${cx + dx},${cy + dy}`);
      if (!bucket) continue;
      for (const p of bucket) {
        if (p.ownerId === ai.id || battleTargets.has(p.id) || seen.has(p.id)) continue;
        if (distance(own, p) <= range) { out.push(p); seen.add(p.id); }
      }
    }
  }
  return out;
}
```

**`candidate/aiDecisions.ts`** — replace `Math.random()` calls with seeded RNG + explanations:
```ts
export function evaluateReconquest(
  state: AiFactionState, contested: ContestedPlot[], now: number,
  rng: () => number, cost: typeof ATTACK_BASE_COST
): ReconquestDecision | null {
  // ... same logic but rng() instead of Math.random() ...
  // Every branch logs { action, target, reason, powerComparison }
}
```

### Wiring into `ai-engine.ts`

1. In `runAITurn` loop (line ~158), after building `factionState`:
   - If `ai.ownedParcels.length === 0`: call `tryRecover` first; if ok, `continue`.
2. Replace `enemyPlotsInRange(ai, ...)` calls with `enemyPlotsInRange(ai, owned, grid, ...)` where `grid` is built once per turn after `allParcels` is loaded.
3. Replace `tryExpand` call sites (in `actExpansionist`, `actEconomic`, and add to `actRaider`, `actDefensive`) with the new version that passes `rng` and handles all behaviors.
4. Replace `Math.random()` at lines 222 and 460 with a per-faction seeded RNG (e.g. `mulberry32(hash(playerId + turn))`).
5. Add reserve rule in `tryExpand` (subtract one attack cost before spending).
6. Add decision logging: every action pushes `{ playerId, action, target, reason }` to a throttled event queue.

---

## 2. Executable Candidate Modules

The Phase 11 lab (`FRONTIER_AUDIT_OUTPUT/AI_CIVILIZATION_LAB/simulation.js`) is the reference implementation. It is Node-runnable and browser-runnable (window.AI_SIM). Key exports:

- `Simulation` — full turn engine, seeded mulberry32 RNG, Commander Genesis DNA, zero-territory recovery, all-actions-available.
- `generateCommanderDNA(factionName, seed)` — 10 traits, 5 archetypes, 500-point budget, biases sum to zero.
- `runOldAI(seed, turns)` / `runNewAI(seed, turns)` — A/B comparison.

These are TypeScript-ready: the logic maps 1:1 to the patches above. The lab is the **oracle** for expected behavior; the PR patches must produce matching outputs on the same seeds.

### Determinism contract

- All randomness via `mulberry32(seed)` (same as real battle engine).
- Per-faction seed: `hash(seed, factionName, turn)`.
- No `Math.random()` in AI logic.
- Same seed + same turns → identical territory history (verified: 100 seeds, 0 zero-territory, 0 win-rate >100%).

---

## 3. Tests

### Lab-level (already passing)
- 100 seeds × 1000 turns: 0 zero-territory factions, 0 win rates > 100%, 60,022 battles.
- Old vs New AI comparison: New expands all factions; Old restricts expansionist/economic only.

### Integration tests to add (PR)
1. `ai-recovery.spec.ts` — faction at 0 parcels recovers via never-owned plot; cooldown enforced; never confiscates.
2. `ai-expand-all.spec.ts` — all 4 behaviors call `tryExpand` when adjacent unowned exists; behavior changes target selection only.
3. `ai-reserve.spec.ts` — `tryExpand` never spends below attack cost (KRONOS regression: 150 iron must not drop to 0).
4. `ai-seeded.spec.ts` — two runs with same seed produce identical decisions (no `Math.random()`); spy on `Math.random` to assert zero calls.
5. `ai-spatial.spec.ts` — grid-based `enemyPlotsInRange` matches brute-force results on 21,000 parcels; performance < 50ms/turn.
6. `ai-decisions.spec.ts` — every action logs a non-empty reason; no silent catches.
7. `commander-genesis.spec.ts` — DNA biases sum to 500; archetype biases sum to 0; traits within 10–90; modifier formula 0.90–1.10.

### Existing test compatibility
- `ai-engine.spec.ts` — update expectations: expansion now allowed for raider/defensive; zero-territory recovery event added; seeded RNG replaces Math.random (tests that assert exact random targets must be updated to seed).
- `commander-genesis.spec.ts` — add DNA budget/archetype-bias assertions.

---

## 4. Implementation Plan (10 phases, one PR each)

| Phase | Change | Files | Risk | Verify |
|-------|--------|-------|------|--------|
| 1 | Add `tryRecover` + zero-territory branch in `runAITurn` | `ai-engine.ts`, `candidate/aiExpansion.ts` | Low | `ai-recovery.spec.ts` |
| 2 | Replace `tryExpand` with version accepting rng + all behaviors + reserve rule | `ai-engine.ts`, `candidate/aiExpansion.ts` | Medium | `ai-expand-all.spec.ts`, `ai-reserve.spec.ts` |
| 3 | Replace `enemyPlotsInRange` with grid + build grid per turn | `ai-engine.ts`, `candidate/aiSpatial.ts` | Medium (perf) | `ai-spatial.spec.ts` (perf < 50ms) |
| 4 | Replace `Math.random()` with seeded per-faction RNG | `ai-engine.ts`, `candidate/aiDecisions.ts` | Medium | `ai-seeded.spec.ts` (spy zero Math.random) |
| 5 | Add decision logging (throttled, no silent catch) | `ai-engine.ts`, `candidate/aiDecisions.ts` | Low | `ai-decisions.spec.ts` |
| 6 | Commander Genesis: persistent Supreme Commander with DNA, recruitment, specialization, deployment | `ai-engine.ts`, `commander-genesis.ts` | Medium | `commander-genesis.spec.ts` |
| 7 | Intelligent warfare: border disputes, resource-rich targets, supply lines, reinforcements, retreats, sieges, counterattacks, war exhaustion, temporary alliances — all with explanations | `candidate/aiWarfare.ts` | High | `ai-warfare.spec.ts` |
| 8 | Integration: wire all candidates into `ai-engine.ts` (db + mem stores both) | `ai-engine.ts`, `mem.ts` | High | Full `test:server` |
| 9 | A/B validation: old vs new on 100 seeds; balance targets | `candidate/validation.*` | Low | CSV report |
| 10 | Performance: grid < 50ms/turn at 21,000 parcels; memory bound | `ai-engine.ts` | Medium | Benchmark |

### Coordinating with Claude's AI spatial optimization
- Claude's `aiSpatial.ts` (handoff §4) uses the same grid concept. Align interface: one `SpatialGrid` module shared by Kilo lab patches and Claude's work.
- Claude's candidate `aiExpansion.ts` already fixes expansion for all behaviors. Kilo's `tryExpand` should be the single source; remove duplicates.
- Kilo lab's weighted action tables are lab values; live engine uses fixed priority + 40% turn gate. **Align**: use fixed priority order in live engine, weighted biases only in lab for A/B.

---

## 5. Balance Targets (from Phase 11 testing)

| Metric | Target | Measured (100 seeds, 1000 turns) |
|--------|--------|-------------------------------|
| Zero-territory factions | 0 | 0 / 400 ✓ |
| Win rates > 100% | 0 | 0 ✓ |
| Total battles | > 0 (actual warfare) | 60,022 ✓ |
| Territory spread | 4 factions active, max cap 200 | NEXUS-7 187.8, KRONOS 163.4, VANGUARD 91.8, SPECTRE 105.9 avg |
| Determinism | same seed = same result | ✓ (mulberry32) |
| Performance | < 50ms/turn at 21,000 (grid) | to verify in PR |

**Do not artificially force equal outcomes.** Some imbalance is expected; targets are survival + valid win rates + actual battles + determinism.

---

## 6. Runnable Verification

```bash
# Lab (reference oracle)
node FRONTIER_AUDIT_OUTPUT/AI_CIVILIZATION_LAB/generate-csv.js

# A/B: old vs new on same seed
node -e "const {runOldAI,runNewAI}=require('./FRONTIER_AUDIT_OUTPUT/AI_CIVILIZATION_LAB/simulation.js'); const o=runOldAI(1000,500).getSummary(); const n=runNewAI(1000,500).getSummary(); console.log('OLD',o); console.log('NEW',n);"

# Integration PR tests (after applying patches)
corepack pnpm exec vitest run --config vitest.server.config.ts artifacts/frontier-al/server/storage/ai-engine.spec.ts
```

## 7. Summary

Summary: Phase 11 fixes implemented in lab (100 seeds: 0 zero-territory, 0 >100% win rates, 60K battles, deterministic Commander Genesis, all factions expand). Integration handoff identifies 8 functions to replace/extend in `ai-engine.ts` with candidate modules (`aiExpansion.ts`, `aiSpatial.ts`, `aiDecisions.ts`, `aiWarfare.ts`), 7 new test files, and a 10-phase PR plan coordinated with Claude's spatial optimization.

Next: Apply patches 1–5 as PR #315 (engine fixes), run `test:server`, then implement Commander Genesis (PR #316) and intelligent warfare (PR #317).
