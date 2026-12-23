# BATTLE COMMANDER INTEGRATION — FRONTIER Phase 12

**Scope:** `FRONTIER_AUDIT_OUTPUT/BATTLE_COMMAND_LAB/`
**Classification:** SIMULATED prototype. Commander integration is client-side only; no live Commander data is read or written.

---

## 1. Commander model used (SIMULATED)

This prototype mirrors the approved Commander Genesis identity model (`shared/commanderGenesis.ts`, `shared/commander.ts`) without reading live state.

| Field | Source | Notes |
|-------|--------|-------|
| id | Genesis profile | `sentinel` \| `phantom` \| `reaper` \| `architect` \| `diplomat` |
| name | Display name | Sentinel / Phantom / Reaper / Architect / Diplomat |
| callsign | Uppercase id | SENTINEL / PHANTOM / REAPER / ARCHITECT / DIPLOMAT |
| archetype | Genesis archetype | Determines doctrine + DNA bias |
| doctrine | Derived | defensive / intel / offense / infrastructure / political |
| specialization | `ARCHETYPE_SPECIALIZATIONS` | Bastion Ward / Veil Recon / Spearpoint / Worldshaper / Meridian Accord |
| ability | Genesis ability | Fortify / Cloak / Annihilate / RapidBuild / Negotiate |
| dna | 10 traits, 500-point budget | INT, LDR, AGG, LOY, ADP, ENG, LOG, DIP, TAC, RES |
| level | 1–5 | XP curve `floor(5000 * 1.18^(level-1))` |
| xp | Stored | Genesis XP curve |
| wins/losses | Battle history | Persisted per Commander |
| readiness | 0–100% | Deployment availability |
| assignment | Current operation | Standby or active mission |
| reputation | -100…100 | Faction standing |

## 2. Commander presence throughout the battle experience

The equipped Commander is present in every battle phase:

| Experience | Commander role |
|------------|----------------|
| War Room sidebar | Portrait, name, callsign, doctrine, readiness, assignment, live recommendation |
| Attack planning (Step 3) | Commander selection with strengths, equipment, deployment restrictions, relevant traits |
| Tactical forecast (Step 5) | Doctrine-specific recommendation based on actual facts |
| Defense panel | Defending Commander identified; doctrine shapes available responses |
| Live tactical decisions | Commander recommendation shown at decision deadline |
| Cinematic playback | Commander name in battle title; phase announcements |
| After-action report | Commander analysis + recommended next actions |
| Rivalry history | Commander vs Commander previous encounters |

## 3. Doctrine-driven recommendations (deterministic, fact-based)

Each archetype approaches the same situation differently. Recommendations derive only from available facts (force strength, enemy defense, intel freshness, morale, reserves, reputation) — never invented achievements.

| Archetype | Doctrine | Sample recommendation |
|-----------|----------|----------------------|
| Sentinel | defensive | "Fortify the threatened perimeter before committing reserves." / "Morale is low — prioritize shield activation and troop recovery over offense." |
| Phantom | intel | "Intelligence is stale — launch reconnaissance before committing forces." / "Prioritize sensor denial and sabotage over a direct assault." |
| Reaper | offense | "Commit maximum force to the primary target — speed and shock decide this battle." / "Full assault on the headquarters; accept casualties for a decisive capture." |
| Architect | infrastructure | "Disable power generators first — shields and turrets degrade without power." / "Damage the warehouse to cap enemy storage and force resource bleed." |
| Diplomat | political | "Weigh the political cost — a siege here hardens faction reputation." / "A limited precision strike achieves the objective without permanent occupation." |

Recommendation inputs (all real, stored values):
- `self.morale`, `self.estimatedStrength`
- `target.knownDefense`, `target.reserves`, `target.powerGrid`
- `intel.freshness` (0–100)
- `factionReputation` (-100…100)

## 4. Different Commanders, same situation

Given identical inputs (attacker 340 troops / 82% win forecast vs known defense 60, intel 78% fresh, morale 85):

- **Sentinel**: "Fortify the threatened perimeter before committing reserves. Our position is strong — reinforce threatened subplots and hold the line."
- **Phantom**: "Intelligence is fairly fresh. Prioritize sensor denial and sabotage over a direct assault. Strike supply infrastructure, not the shield gen."
- **Reaper**: "Commit maximum force to the primary target. Full assault on the headquarters; accept casualties for a decisive capture."
- **Architect**: "Identify the target's infrastructure dependencies before striking. Disable power generators first."
- **Diplomat**: "Weigh the political cost. A limited precision strike achieves the objective without permanent occupation."

## 5. Integration points with live game (PROPOSED, not implemented)

| Live file | Integration point | Status |
|-----------|-------------------|--------|
| `shared/commanderGenesis.ts` | DNA traits, archetype, specialization, ability | Read-only reference |
| `shared/commander.ts` | Commander persistence model | Read-only reference |
| `client/src/components/game/commander/shared.ts` | PORTRAIT images (sentinel/phantom/reaper only) | architect & diplomat missing in live client |
| `client/src/pages/battle-planner.tsx` | Step 3 commander selection | Would extend existing stepper |
| `server/storage/db.ts` | Commander battle record, wins/losses | No writes in prototype |

## 6. What is NOT integrated (SIMULATED only)

- No live Commander data is read from the server or database.
- No commander XP, wins/losses, or readiness is persisted.
- No wallet spend, blockchain, or ASA Commander NFT operations.
- architect and diplomat portraits are placeholders (live client lacks them).

## 7. Classification

| Element | Classification |
|---------|----------------|
| Commander Genesis model reference | EXISTING (shared/) |
| Commander portraits (sentinel/phantom/reaper) | EXISTING (client/assets) |
| Commander presence in War Room | SIMULATED |
| Doctrine recommendations | SIMULATED |
| Commander battle record persistence | PROPOSED |
| Live Commander data binding | UNAVAILABLE |
