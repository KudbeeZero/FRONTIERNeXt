# Frontier balance scenarios (Claude, read-only, 2026-12-22)

Every number below is produced by `balance/balance-scenarios.mjs` (`node balance/balance-scenarios.mjs`), which copies the constants and formulas of `main` `c1dae3d` with file:line references. **"Current"** reproduces the server today. **"Proposed"** is labelled and is a suggestion for the owner, not current behaviour. Mechanics marked dormant in the truth matrix have no current numbers because the game does not apply them.

## A. Mining yield per action (iron/fuel/crystal), current server formula
- Unupgraded mountain plot, richness 72: 28/3/1
- Same, active satellite (+25%): 36/4/1
- Same, influence 50 after attacks: 14/1/0
- Same, 1 yield upgrades (multiplier 1.2): 34/4/1
- Same, 5 yield upgrades (multiplier 2.0): 57/6/2
- Same, 10 yield upgrades (multiplier 3.0): 86/10/4
- Same, 25 yield upgrades (multiplier 6.0): 172/20/8
- Rounding: plains richness 30 crystal = floor(4×1×0.30) = 1 (a fractional 1.2 is lost every action)

## B. Yield-upgrade payback (current: no cap)
- Upgrade #1: +6 iron per mine for 75 iron + 50 fuel → iron payback 13 mines (65 min)
- Upgrade #5: +6 iron per mine for 75 iron + 50 fuel → iron payback 13 mines (65 min)
- Upgrade #10: +6 iron per mine for 75 iron + 50 fuel → iron payback 13 mines (65 min)
- Upgrade #20: +6 iron per mine for 75 iron + 50 fuel → iron payback 13 mines (65 min)
- Every upgrade pays back its iron in a few hours and gains are linear, so the dominant strategy is to upgrade without end: production grows without bound (runaway).

## C. Data Centre (advertised +5/10/15% per level)
- Current (cumulative 0.05×level per level-up): L1: ×1.05, L2: ×1.15, L3: ×1.30 → +30% at level 3 (advertised +15%).
- Proposed: set, not add — multiplier contribution = 0.05×level → +15% at level 3.

## D. Sabotage (halve yield for 30 min) — current restore is lossy (db.ts:1782, debuffCleanup.ts:51-55)
- multiplier 1.0, sabotaged 1× while active → after expiry 1.00 (restored)
- multiplier 1.6, sabotaged 1× while active → after expiry 1.60 (restored)
- multiplier 2.4, sabotaged 1× while active → after expiry 2.00 (PERMANENT LOSS 0.40)
- multiplier 3.0, sabotaged 1× while active → after expiry 2.00 (PERMANENT LOSS 1.00)
- multiplier 1.0, sabotaged 2× while active → after expiry 0.50 (PERMANENT LOSS 0.50)
- multiplier 1.0, sabotaged 3× while active → after expiry 0.25 (PERMANENT LOSS 0.75)
- Proposed: never write the debuff into yieldMultiplier; apply ×0.5 at calculation time while sabotageDebuffUntil > now (no restore step, no stacking beyond one active sabotage).

## E. EMP (defence −2 for 10 min) — current restore over-grants (db.ts:1759, debuffCleanup.ts:40-44)
- defence 1, EMP ×1 → after expiry 3 (FREE +2)
- defence 2, EMP ×1 → after expiry 3 (FREE +1)
- defence 5, EMP ×1 → after expiry 5 (restored)
- defence 10, EMP ×1 → after expiry 10 (restored)
- defence 5, EMP ×2 → after expiry 3 (PERMANENT −2)
- defence 3, EMP ×3 → after expiry 3 (restored)
- Proposed: apply −2 at calculation time while empDebuffUntil > now; never edit defenseLevel.

## F. Battle forecast vs server (defence side)
- plains def 3 (none): client forecast 45.0 vs server 45.0 (0% stronger than shown)
- volcanic def 5 turret L2: client forecast 60.0 vs server 110.5 (84% stronger than shown)
- swamp def 9 shield_gen L2: client forecast 81.0 vs server 159.5 (97% stronger than shown)
- mountain def 10 fortress L1 turret L3: client forecast 195.0 vs server 238.0 (22% stronger than shown)
- Turret/shield/fortress count twice on the server: their build adds +3/+5/+8 to defenseLevel (×15 = 45/75/120 power) AND the resolver adds 5 per level. Whether that is intended is an owner decision.

## G. Maximum stacking (current, mountain richness 100, influence 100) — before the storage clamp of 800 per mine
- 10 yield upgrades + Data Centre L3 (+0.30 as built) + satellite: 165/19/8 per mine vs unupgraded 40/4/2
- Proposed cap example (owner decision): yield upgrades max 5 (+100%), multiplicative stack capped at ×2.5 total → 100/12/5

## H. Dormant mechanics — proposed numbers (not current behaviour)
Unwired today (truth matrix M06, M07, M25–M28, M22). Proposed, for a mountain plot with richness 72 (28.8 iron before rounding, 28 per mine unmodified), applied by the stacking order in `FRONTIER_MODIFIER_ARCHITECTURE.md`:
| Mechanic | Proposed rule | Iron per mine |
|---|---|---|
| Unpowered resource subplot | ×0.75 while no energy subplot in the grid | 21 |
| SPECTRE resource archetype | ×1.15 (as advertised) | 33 |
| Extraction Complex · Iron Operations L1/L2/L3 | ×1.10 / 1.20 / 1.30, iron only | 31 / 34 / 37 |
| Full subplot control | ×1.5 (as advertised) — needs a design for how subplot shares relate to the macro plot first | 43 |
| Orbital resource burst | ×1.5 for 10 min on the struck plot | 43 |
| Orbital hazard (EMP storm) | ×0.6 for 8 min | 17 |
| Commander defence bonus | +bonus × 15 power (same scale as one defence level), counted once | — |

Combined maximum under the proposal (investment capped at ×2.5, every bonus active, global cap ×4): 28.8 × 4 = **115 iron per mine**, against **165 today** with 10 uncapped upgrades and the Data Centre over-grant (G) — the proposal activates every advertised benefit and still produces less than today's uncapped stacking.

## Risks found
1. **Runaway production (current).** Yield upgrades are uncapped and pay back in 65 minutes at every level (B). **Correction (sprint, `candidate/results/economy-sim.txt`):** each mine is clamped to the plot's free storage (800 by default; `db.ts:821-829`) and richness depletes to 40 (`db.ts:841-843`), so the per-mine yield is storage-capped (~800 from day 7), not unbounded. A greedy player still mines ~27× more iron in 30 days than under the proposed caps (3.75M vs 138k on plains), and keeps buying upgrades that no longer change anything. Fix before activating any new yield bonus.
2. **Permanent damage from sabotage (current).** Any plot above ×2.0 loses its excess permanently; repeat sabotage while active compounds (D). This punishes exactly the players who invested most.
3. **Free defence from EMP (current).** EMP on a defence-1 plot grants +2 after expiry (E). An attacker can unintentionally (or a friend deliberately) raise a plot's defence.
4. **Data Centre over-grant (current).** +30% at level 3 instead of +15% (C).
5. **Misleading battle forecasts (current).** The defender is understated by up to 97% when the target has improvements or a biome where the two tables disagree (F). Players attack expecting to win and lose.
6. **Rounding loss.** Low yields lose up to a whole unit per action (A). In the simulation, **desert crystal floors to 0 on every mine** under both rule sets once richness reaches 40 (4 × 0.3 × 0.40 × 2 = 0.96): carry the fractional remainder.

## Validation needed before activating anything
- A simulation over a season (AI + players) comparing total resources minted per day before and after, using the existing `sim` harness.
- Owner decisions on caps (investment, global) and on the turret/shield/fortress double count (M14).
