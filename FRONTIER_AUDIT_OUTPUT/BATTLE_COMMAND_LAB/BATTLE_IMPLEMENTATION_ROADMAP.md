# BATTLE IMPLEMENTATION ROADMAP — FRONTIER Phase 12

**Scope:** `FRONTIER_AUDIT_OUTPUT/BATTLE_COMMAND_LAB/`
**Status:** Prototype deliverables complete. Roadmap is PROPOSED (not committed to live game).

---

## Deliverables created (this phase)

| File | Purpose | Classification |
|------|---------|----------------|
| `BATTLE_COMMAND_ENGINE.js` | Deterministic battle engine, live-parity verified (mulberry32, resolveBattle, exact k/21 forecast, commander recommendations, subplot effects, battle names, balance simulation) | SIMULATED |
| `FRONTIER_BATTLE_COMMAND.html` | Cinematic War Room prototype: 7 nav sections, 6-step attack planner, defense panel, cinematic canvas, AAR, notifications, mobile sheet | SIMULATED |
| `BATTLE_EXPERIENCE_AUDIT.md` | Current player experience audit, UX problems, existing vs proposed separation, traced server calculation | Documentation |
| `BATTLE_COMMANDER_INTEGRATION.md` | Commander Genesis integration, doctrine recommendations, presence across battle phases | Documentation |
| `BATTLE_BALANCE_RESULTS.csv` | Deterministic seeded balance simulation across biomes and scenarios (sampled and exact win rates) | SIMULATED data |
| `generate-balance-csv.cjs` | Regenerates the balance CSV from the engine | Tooling |
| `battle-lab-parity.test.mts` | Parity test: the lab engine (also loaded by the page) vs the live server resolver, 5,000 battles + exact forecast | Test |
| `BATTLE_SUBPLOT_WARFARE.md` | Center-plus-eight subplot model, facility effects, occupation vs ownership boundary | Documentation |
| `BATTLE_NOTIFICATION_DESIGN.md` | Notification preferences, types, quiet hours, limits, deep links, returning player | Documentation |

## Walkthrough (lightweight gameplay)

1. Open `FRONTIER_BATTLE_COMMAND.html` in a browser.
2. **Select a civilization** — Overview shows factions (NEXUS-7, KRONOS, VANGUARD, SPECTRE) with doctrine, strength, territories.
3. **Select a Commander** — Sidebar Commander card (default Reaper). Switch commanders in Commanders panel; each gives different recommendations.
4. **Inspect a rival** — Intelligence panel shows enemy faction profiles, intel freshness, relationship.
5. **Plan an offensive** — Offense panel: Step 1 pick a target, Step 2 choose objective, Step 3 assign Commander, Step 4 deploy forces (live recalculation), Step 5 view forecast (win chance + uncertainty range), Step 6 final authorization (Launch / Modify / Run Simulation / Cancel).
6. **Allocate resources** — Sliders for troops, iron, fuel, crystal; remaining balance shown live.
7. **Launch a simulated battle** — Click Launch Operation; opens cinematic canvas.
8. **Receive a defensive alert** — Sidebar "Simulate Incoming Threat" → Defense panel shows incoming threat, defending commander, ETA, response options.
9. **Make meaningful tactical decisions** — Cinematic includes a tactical decision phase (commit reserves); defense panel offers fortification/shield/reinforcement/counterattack/evacuation/decoys/repairs/allied assistance, each with cost/cooldown/benefit/counter.
10. **Watch cinematic resolution** — Orbital view → descent → fleet → troops → shields → turrets → impacts → resolution; pause/skip/replay/speed/reduced-motion/low-perf/sound controls.
11. **Understand the outcome** — After-action report with victory/defeat, commanders, resource expenditure, casualties, damage, territory effects, XP, calculation breakdown.
12. **Replay the battle** — AAR "Watch Replay" restarts cinematic.

## Classification key

| Tag | Meaning |
|-----|---------|
| EXISTING | Present in live FRONTIER-AL codebase |
| SIMULATED | Reproduced in this prototype; deterministic, client-side, no live state |
| PROPOSED | Designed here, not implemented in live game |
| UNAVAILABLE | Deliberately excluded (live spend, blockchain, production DB, real notifications) |

## Proposed implementation sequence (not committed)

1. **Phase A — Foundation** (no app changes): ~~Validate `BATTLE_COMMAND_ENGINE.js` against `server/engine/battle/resolve.ts`~~ — done 2026-12-23 (`battle-lab-parity.test.mts`, 4/4; the page now loads the same engine file). Remaining: unit tests for subplot effects.
2. **Phase B — Commander experience**: Wire Commander Genesis into battle planner step 3; add doctrine recommendations to forecast; surface commander in sidebar. Requires architect/diplomat portraits in live client.
3. **Phase C — Attack planning**: Add Step 2 (objective) to planner; replace the clamped A/(A+D) win-chance % with the exact k/21 forecast from shared server math; add final-authorization cinematic briefing.
4. **Phase D — Defense experience**: Add incoming-threat alert, defense response panel, standing orders with bounded allowance, no autonomous wallet spend.
5. **Phase E — Cinematics**: Add battle replay canvas with phases, pause/skip/replay/speed, accessibility controls (reduced motion, low perf).
6. **Phase F — After-action report**: Add AAR with calculation breakdown, commander analysis, recommended next actions; named battle records from stored simulation events.
7. **Phase G — Subplot warfare**: Add center-plus-eight subplot panel; temporary occupation tracked separately from NFT ownership; liberation/repairs/recovery.
8. **Phase H — Notifications**: Preferences (in-game, push, Telegram, email, companion), quiet hours, limits, deep links; no live services.
9. **Phase I — Balance**: Deterministic seeded simulations across offensive/defensive combinations; escalating costs for repeated attacks; recovery windows.
10. **Phase J — Mobile**: Bottom-sheet command interface; one-handed controls; responsive breakpoints.

## Constraints respected

- No new worktrees.
- No application source modifications.
- No real attacks.
- No database writes against the live game.
- No blockchain transactions.
- No paid services.
- No interference with Claude or Codex.
- Proposed functionality is clearly marked; not presented as live gameplay.
