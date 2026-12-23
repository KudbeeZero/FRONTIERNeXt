# Frontier gameplay repair roadmap (Claude, 2026-12-22)

Inputs: `FRONTIER_GAMEPLAY_TRUTH_MATRIX.csv` (38 mechanics: 7 working, 5 partial, 7 incorrect, 7 display only, 5 dormant, 7 unverified), `FRONTIER_MODIFIER_ARCHITECTURE.md`, `FRONTIER_BALANCE_SCENARIOS.md`, overnight findings I-2…I-12. Owner direction: implement advertised benefits and penalties where intentional and balanced; players get what they earn; nothing unbalanced goes live without validation.

Order: first stop the game from **taking** things from players or **lying** about outcomes, then build the shared calculation, then **deliver** promised benefits one at a time. Each unit is one small PR with a failing-first test, run in sequence behind Genesis (Codex holds the checkout and the next PR slot).

## Wave 1 — stop harm (correctness; no new balance decisions)
| Unit | Fixes | Test that must fail first | Owner decision |
|---|---|---|---|
| R1 Sabotage and EMP as timed effects | M09, M10: permanent loss / free defence | Sabotage a ×3.0 plot, expire → still ×3.0; EMP a defence-1 plot, expire → 1; double sabotage → restored | Repair already-damaged plots? (no history is stored; propose: leave, announce) |
| R2 Data Centre by current level | M04: +30% → +15% at L3 | Build L1→L3 → multiplier contribution 0.15 | Existing L2/L3 plots keep their extra? (propose: recompute) |
| R3 Battle forecast = server | M15, M16, M13 | Forecast and `resolveBattle` agree on fixtures with turrets, radar, volcanic/swamp | Which biome defence table is right (UI or battle)? |
| R4 ASCEND display | I-6, I-7, M31 | Command Center pending = header = server for the same plot | Approved display-only scope (overnight decision b) |
| R5 Siege splash neighbours | M12 | Target with a neighbour beyond the first 500 rows is splashed; unrelated far plots are not | — |

## Wave 2 — one authoritative calculation
| Unit | Content |
|---|---|
| R6 `shared/modifiers` for mining | Extract today's mining formula unchanged; `db.ts` and `mem.ts` call it; snapshot tests on balance A |
| R7 Breakdown in the UI | Plot card (replaces I-2's invented numbers), mining toast and battle report show the same `Breakdown` |
| R8 Combat on the same module | Battle powers and the forecast share one function; parity test in CI |
| R9 Yield cap | Cap yield upgrades and the total multiplier (M03 runaway); needs owner caps |

## Wave 3 — deliver advertised benefits (each after its balance scenario is approved)
| Unit | Mechanic | Proposed rule (balance H) | Validation |
|---|---|---|---|
| R10 | Orbital burst and EMP-storm hazard (M06, M07) | ×1.5 / ×0.6 mining; −20% defence in battle (constant exists) | Season sim: total minted per day |
| R11 | Commander defence bonus (M22) | +bonus × 15 defence power, counted once | Battle sim win-rate by tier |
| R12 | Subplot faction archetype bonus (M25) | As advertised (+15% extraction SPECTRE etc.) | Sim by faction: no faction > +10% economy |
| R13 | Power dependency (M27) | Unpowered resource subplots ×0.75, fortress offline | Grid sims; UI must show "unpowered" |
| R14 | Extraction Complex branches (M26) | +10/20/30% per resource | Needs subplot production design |
| R15 | Subplot share and full control (M28) | Needs a design: how subplot yields relate to the macro plot | Design doc first |
| R16 | Drone scouting (M34) | Report the target's defence, improvements and stores after 15 min | Privacy review (what a scout may reveal) |
| R17 | Early-adopter perks (M36) | Track eligibility now; apply as a permanent investment modifier at launch | Owner/legal: is this still promised? |
| R18 | AI faction presets (M24) | Apply to AI attacks or delete | AI sim |

## Wave 4 — verify the unverified
Orbital strike permanence (M11), turret double count (M14), attack-cooldown max (M18), cascade penalty (M20), Commander lock (M23), terraform previews (M33), rare drops (M35), weapons (M37, Kilo's preserved stash) — one read-only pass with targeted tests each.

## How to verify each unit (Claude)
Same as #314: failing-first test, CI green on the head, browser check on the local stack with before/after screenshots and the breakdown visible, and the balance script re-run to show the number changed exactly as proposed.

## Owner decisions needed (collected)
1. Biome defence: UI table or battle table?
2. Turret/shield/fortress: count once (in `defenseLevel` or as improvement power), or keep both?
3. Caps: yield upgrades and total multiplier.
4. Plots already damaged by sabotage/EMP restores: repair or leave.
5. Early-adopter perks: keep the promise?
6. Order of Wave 3 after Genesis.
