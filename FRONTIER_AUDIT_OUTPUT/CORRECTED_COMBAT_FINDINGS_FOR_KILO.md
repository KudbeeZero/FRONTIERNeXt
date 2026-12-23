# Combat calculation verification (read-only, against 06483dd / perf branch base)

Live path: CommanderPanel -> routes.ts attack route -> storage/db.ts deployAttack (1474)
 -> engine/battle/profileAdapter.ts buildLaunchProfile -> buildLegacyBattleInput (334)
 -> engine/battle/resolve.ts resolveBattle (27) -> stored attackerPower/defenderPower
 -> db.ts resolution (~2020) resolveBattleFromPowers (resolve.ts:114) -> replay (snapshotReplay.ts).

## Worked example (live constants, real formulas)
Attacker: 20 troops, 10 iron, 10 fuel, Reaper commander (+30), 10 crystal committed. Radar none, morale none.
Defender: defenseLevel 5, improvements turret L2, biome forest.

| Case | Attacker power | Defender power | Ratio | Notes |
|---|---|---|---|---|
| A. no crystal | 243.00 | 93.50 | 2.599 | 200 + 5 + 8 + 30 |
| B. + 10 crystal (live) | 255.00 | 93.50 | 2.727 | crystal adds exactly 12 = 10 x 1.2 (applied once) |
| C. B + morale (15%, live) | 216.75 | 93.50 | 2.318 | 255 x 0.85 |
| D. B + morale (25%, schema value) | 191.25 | 93.50 | 2.045 | 255 x 0.75 (not used at runtime) |
| E. B + defender Commander +10 (unimplemented) | 255.00 | 103.50 | 2.464 | illustrative only |

Random factor: r in [-10, 10] inclusive (randInt inclusive), attacker x (1 + r/100).

## Win probability: client preview vs server
Client: winChance = clamp(A/(A+D), 5, 95) (CommanderPanel.tsx:241).
Server: win iff A x (1 + r/100) > D, r uniform over 21 integers.

| A/D | Client | Server |
|---|---|---|
| 0.50 | 33.3% | 0.0% |
| 0.90 | 47.4% | 0.0% |
| 1.00 | 50.0% | 47.6% |
| 1.10 | 52.4% | 95.2% |
| 1.20 | 54.5% | 100.0% |
| 2.00 | 66.7% | 100.0% |

## Findings
- Crystal contribution (Kilo P1): FALSE POSITIVE on the live path. resolve.ts does not import
  CRYSTAL_POWER_FACTOR, but buildLegacyBattleInput adds crystal x 1.2 into commanderBonus before
  resolveBattle. Verified by the table (+12, once). Still fragile: any caller that passes a
  BattleInput without that term silently drops crystal (sim.ts, smoke.ts). PARTIALLY IMPLEMENTED
  as a design, not a live defect. Regression test should pin the +12 contribution.
- Commander defense bonus (P1): CONFIRMED. schema.ts defines baseDefenseBonus / defenseBonus;
  no battle code reads it (grep: only routes.ts:1297 display and db.ts:1685 mint). deployAttack
  has no defender Commander input.
- Sabotage mining penalty (P1): CONFIRMED. sabotageDebuffUntil is written at db.ts:1784 and
  cleared by util/debuffCleanup.ts; no read in mineResources (db.ts:791).
- Morale discrepancy (P2): CONFIRMED. Two exports named MORALE_ATTACK_PENALTY: tuning.ts:28 = 0.15
  (used by resolve.ts, db.ts, mem.ts), shared/schema.ts:774 = 0.25 (no importer). Launch record in
  profileAdapter.ts:293 stores 75 (25%) while runtime applies 15%. snapshotReplay.ts:308 comment says
  replay is version-locked, but morale is re-applied from the current tuning constant, so it is not.
  The authoritative runtime value is 0.15; the intended design value is an owner decision.
- Client/server win model (P1): CONFIRMED (table above).
- Faction presets (Kilo: "applied when AI attacks"): FALSE POSITIVE. AI_FACTION_PRESETS appears only
  in tuning.ts and tuning.spec.ts; no battle path reads it.
- Weapon modifiers: UNVERIFIED. profileAdapter.ts:198 states weapon archetype is not modelled.
- Building defense (turret/shield_gen/fortress): server IMPLEMENTED (resolve.ts:57-59, 5 per level);
  client preview OMITS it. Counts toward the preview mismatch above.
- Commander attackBonus units: CONFIRMED doc/code mismatch. Code adds the bonus as flat power
  (resolve.ts:35; Reaper 30 = 3 troops). GAME_MANUAL.md:428 and snapshotReplay.ts:298 describe a
  percentage. Balance impact needs an owner decision before any change.
- Orbital hazard: server applies it, but deployAttack always passes orbitalHazardActive: false
  (profileAdapter.ts:253). Not reachable from the live launch path.

## Replay fidelity
Stored launch powers are the pre-randFactor base (db.ts:1599). Resolution re-applies the seeded
randFactor from the stored seed. snapshotReplay.ts:324 derives a placeholder seed and discards it, so
the replay path does not reproduce the stored seed. UNVERIFIED end to end; needs a test.
