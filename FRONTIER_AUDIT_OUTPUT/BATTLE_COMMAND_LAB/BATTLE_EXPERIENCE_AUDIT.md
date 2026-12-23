# BATTLE EXPERIENCE AUDIT — FRONTIER Phase 12

**Scope:** `FRONTIER_AUDIT_OUTPUT/BATTLE_COMMAND_LAB/`
**Status:** Prototype (simulated). No application source modified, no live data, no blockchain transactions.

## Classification key used throughout this phase

| Tag | Meaning |
|-----|---------|
| `EXISTING` | Present in the live FRONTIER-AL codebase (client pages, server battle engine, shared schema). |
| `SIMULATED` | Reproduced in this prototype for demonstration; deterministic, client-side, no live state. |
| `PROPOSED` | Designed here, not implemented in the live game. |
| `UNAVAILABLE` | Deliberately excluded (live wallet spend, blockchain, production DB, real notifications). |

---

## 1. Current player experience — how a battle is entered today

### War Room (`client/src/pages/battles.tsx`) — EXISTING
- Three tabs: Battle Log (history), Live (active battles resolving in ~10 min), Leaderboard.
- History shows attacker vs defender, plot #, biome, outcome (conquered/repelled), pillaged resources, power bar, time ago.
- Live tab polls `/api/admin/battles-live` every 5s; shows countdown and progress pulse.
- No commander presence, no planning, no forecast, no cinematic, no defense response.

### Attack menu / Battle Planner (`client/src/pages/battle-planner.tsx` + `components/game/BattlePlanner.tsx`) — EXISTING
- 5-step compact stepper: Target → Origin → Commander → Commitment → Review.
- Target selector shows plot, faction, biome, defense level, richness, distance, relationship.
- Origin evaluation with recommended launch plot.
- Commander cards with availability (active battles / max concurrent, locked countdown, maxed).
- Commitment sliders for troops, extra iron/fuel/crystal; balance footer; affordability check.
- Outcome preview: attacker power, defender power, win chance % (single number, no uncertainty range).
- Footer CTA: Launch Operation / Modify / Cancel; calls `useAttack()` mutation → real server.

### Defense menu — EXISTING (partial)
- No dedicated defense UI. Incoming attacks surface only as live battles in `/battles`.
- No standing orders, no offline doctrine, no resource evacuation, no counterattack option.

### Territory selection — EXISTING
- Globe (`client/src/components/game/globe/**`); parcels with owner, biome, defense level, richness.
- Battle target resolver enforces ownership (cannot attack own parcels).

### Commander selection — EXISTING (partial)
- Commander Genesis (`shared/commanderGenesis.ts`, `shared/commander.ts`): 5 archetypes (sentinel, phantom, reaper, architect, diplomat), 10 DNA traits, 500-point budget.
- Client shows tier/companion emoji (`components/game/commander/shared.ts`): sentinel=🐺 Iron Wolf, phantom=🦊 Shadow Fox, reaper=🦅 Apex Raptor.
- architect and diplomat have no portraits/companions in the live client.

### Weapons inventory — EXISTING
- `pages/armory.tsx`, `shared/weapons/`, `useWeapons.ts`. Weapon archetypes exist but are not consumed by battle resolution.

### Battle calculations — EXISTING (server)
- `server/engine/battle/resolve.ts`: deterministic `resolveBattle(input)`. Attacker power = troops×10 + iron×0.5 + fuel×0.8 + commanderBonus; morale debuff −25%. Defender = (defenseLevel×15 + improvements×5) × biomeMod. Rand factor ±10% via mulberry32. Outcome attacker_wins/defender_wins. Pillage 30% on attacker win.
- `server/engine/battle/tuning.ts`: BIOME_DEFENSE_MOD (water 0.5 … mountain 1.4), PILLAGE_RATE 0.3, RAND_FACTOR_MAX 10, AI faction presets.
- `server/engine/battle/sim.ts`: balance harness, 10k trials per biome.
- `server/engine/battle/random.ts`: mulberry32 + hashSeed.
- `server/engine/battle/types.ts`: BattleInput / BattleResult shapes.
- `server/engine/battle/replayLog.ts`, `snapshotReplay.ts`: replay logging.

### Battle history — EXISTING
- `/api/battles/history` with pagination, outcome filter, player search. `battles.tsx` renders it.

### Notifications — EXISTING (partial)
- `use-toast.ts` (in-app toast only). No push/Telegram/email/companion. No quiet hours, no opt-in preferences, no deep links.

### Reinforcement mechanics — EXISTING (partial)
- `subplotArchitecture.ts` catalog: logistics_nexus role covers reinforcement/transfer capacity (catalog_only, not consumed).
- No live reinforcement UI or reinforcement arrival in battles.

### Subplots — EXISTING (catalog only)
- `shared/subplotArchitecture.ts`: 6 facility archetypes (assault_foundry, siege_battery, defense_bastion, recon_array, extraction_complex, logistics_nexus), 3 branches each, catalog_only, zero gameplay effect.
- Legacy sub-parcel archetypes: resource, trade, fortress, energy.

### Tactical Terminal — EXISTING (partial)
- `pages/MissionControl.tsx` (internal, informational, no wallet/chain). No tactical battle terminal.

---

## 2. Identified UX problems

| # | Problem | Severity |
|---|---------|----------|
| 1 | No guided deployment — planner jumps target→origin→commander→commitment with no objective choice or forecast uncertainty. | High |
| 2 | Win chance shown as a single false-precision percentage, no range/uncertainty. | High |
| 3 | Commander absent from battle experience; no doctrine-driven recommendations. | High |
| 4 | No defense experience — no incoming threat alert, no response options, no standing orders. | High |
| 5 | No cinematic battle presentation; no replay, pause, skip, speed, reduced motion. | Medium |
| 6 | No after-action report with calculation breakdown or commander analysis. | Medium |
| 7 | No subplot warfare UI; center-plus-eight model not presented. | Medium |
| 8 | No rivalry/military-history narrative layer. | Low |
| 9 | No notification preferences or deep links; toast-only. | Low |
| 10 | No mobile command interface; desktop planner cramped on small screens. | Medium |

---

## 3. Separation: existing vs proposed

**EXISTING (live game, referenced but not modified):**
- Battle engine `resolveBattle`, `resolveBattleFromPowers`, tuning, mulberry32, hashSeed.
- BattlePlanner 5-step stepper, target/origin/commander/commitment/review.
- Battles page (history/live/leaderboard), power bar, pillage.
- Commander Genesis DNA + 5 archetypes + companion emoji.
- subplotArchitecture catalog (6 facility types, catalog_only).
- schema.ts: Player, LandParcel, Battle, CommanderTier, BiomeType.

**SIMULATED (in this prototype, deterministic client-side):**
- `BATTLE_COMMAND_ENGINE.js`: mirror of resolveBattle, forecast with uncertainty range, commander recommendations, subplot effects, battle-name generation, balance simulation.
- `FRONTIER_BATTLE_COMMAND.html`: full War Room with 7 nav sections, 6-step attack planner, defense panel, cinematic canvas, AAR, notifications, mobile sheet.

**PROPOSED (not implemented):**
- Live wallet spend, blockchain transactions, MainNet/TestNet, real push/Telegram/email.
- Production database writes, migrations, NFT ownership transfer.
- Commander architect/diplomat portraits (live client lacks them).

**UNAVAILABLE (deliberately excluded per mission constraints):**
- Real attacks, live battles against the production game, database writes, blockchain transactions, external notification services.

---

## 4. Traced server calculation (mirrored in prototype)

```
Attacker Power = troops×10 + iron×0.5 + fuel×0.8 + crystal×1.2 + commanderBonus
  (×0.75 if morale debuff active)
Defender Power = (defenseLevel×15 + Σ improvements[turret/shield_gen/fortress]×level×5)
  × BIOME_DEFENSE_MOD[biome]  (×0.8 if orbital hazard)
Rand Factor = mulberry32(seed) → ±10%
Outcome = (Attacker × (1 + rand/100)) > Defender ? attacker_wins : defender_wins
Pillage = 30% of stored resources (attacker win only)
Seed = hashSeed(battleId, startTs) → deterministic & reproducible
```

---

## 5. Recommendations (proposed, not live)

- Add a 6th planner step: Objective (recon, raid, precision strike, sabotage, assault, siege, blockade, occupation).
- Show win chance as uncertainty range (low–high), not a single percentage.
- Equip the Commander throughout the battle; doctrine-specific recommendations (Sentinel defensive, Phantom intel, Reaper aggressive, Architect infra, Diplomat political).
- Add defense experience: incoming threat alert, response options with cost/cooldown/benefit/counter, standing orders with bounded allowance, no autonomous wallet spend.
- Add cinematic battle canvas (orbital view → descent → fleet → troops → shields → turrets → impacts → reinforcement → AAR) with pause/skip/replay/speed/reduced-motion/low-perf/sound.
- Add after-action report with calculation breakdown, commander analysis, recommended next actions.
- Add subplot warfare panel (center + eight), temporary occupation tracked separately from NFT ownership.
- Add notification preferences (in-game, push, Telegram, email, companion), quiet hours, opt-in, deep links.
- Add mobile bottom-sheet command interface.

---

**Bottom line:** The live game has a solid deterministic battle engine and a functional planner, but the player experience lacks guidance, uncertainty transparency, commander presence, defense, cinematics, and post-battle narrative. This prototype simulates all of them client-side without touching live code or data.
