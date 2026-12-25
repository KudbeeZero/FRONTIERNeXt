# Continuum Lab: continuum-lab/1 against continuum-lab/2, experiment by experiment

Date 2026-12-25. Lead analysis (Claude 1). Engine `9489718` in every run below (unmodified runtime; source kept outside this repo).

## Sources (all preserved, with SHA-256 manifests)

| Set | App | Folder (under `FRONTIER_EVIDENCE/`) | Runs |
|---|---|---|---|
| /1 | `d1858d5` | `continuum-lab-runs/` | 6 experiments |
| /2 **pinned** | `c36bee2` | `continuum-lab-runs-v2/app-c36bee2-engine-9489718/` (read-only) | 9 experiments |
| /2 current | `36ecd5b` | `continuum-lab-runs-v2/app-36ecd5b-engine-9489718/` | 12 experiments |

- The pinned set is byte-for-byte the `b8b0c5d` recording apart from the app commit and the timings. This was checked field by field.
- The first `09b2438` recording is also kept. Two of its experiments were above `MAX_BUILDING_LEVEL`, and the contract refused them as INVALID.

## Method: a third, exact opinion

Two sides cannot tell which of them is wrong. A third evaluator (the "oracle") applies **Frontier's own `settle()` rules in exact rational arithmetic**:
- the biome multipliers, fertility, richness/100 and supply/demand are taken as written in the source;
- no float64 rate is read;
- the rules are `produce` and `settle` from `shared/territory.ts` and the reward accrual from `shared/baseRewards.ts`.

For every numeric field the oracle says:
- whether the **engine** equals the exact rules;
- whether **Frontier**'s double is:
  - **EXACT**;
  - **REPRESENTATION**: the nearest double to the exact value, so the error is at most ½ ulp and the same number in float64;
  - **FLOAT ARITHMETIC**: further away, with the distance in ulps.

Checking the oracle: three deliberately wrong rules were each detected.
- Construction ignored: 9 fields flagged.
- Power efficiency ignored: 1 field flagged.
- Cap ignored: 21 fields flagged.

The oracle is a lead analysis tool kept beside the evidence, not in this repository. Its output is in `continuum-lab-runs-v2/analysis/`.

## Result in one line

Across all 27 recorded experiment runs (6 in /1, 9 pinned /2, 12 current /2):
- **the engine never disagrees with Frontier's exact rules (0 engine errors);**
- buildings and construction state always agree;
- **every MISMATCH is in Frontier's float64**, not in the rules.

## /1 against pinned /2, every experiment

| Experiment | /1 | /2 pinned | Why the verdict changed (or did not) | Differences, classified by the oracle |
|---|---|---|---|---|
| `constant-rate-1h` | PASS | **MISMATCH** | /1 compared Frontier's shortest decimal (416.32), a rounding; /2 compares the double itself | iron 10408/25 and crystal 1301/25: **representation** (Frontier holds the nearest double). Not a simulation error |
| `cap-saturation-24h` | PASS | **MISMATCH** | same | crystal 28349/25 = 1133.96: **representation** |
| `construction-at-target-1h` | PASS | **MISMATCH** | same | iron and crystal as constant-rate: **representation**. Construction applied at the target, no production after: exact |
| `construction-boundary-24h` | PASS | PASS | Every value is an integer (all stocks at the cap of 1900), exact in float64 | none. Weak test: saturation hides the boundary |
| `reward-partial-1h` | MISMATCH | MISMATCH | Unchanged. The residual is now the exact difference from the double (/1 printed it shortened) | rewardProgress exact 5/2: Frontier **float arithmetic**, 26 ulp below 2.5. Computed as (1900 − 1880.4)/0.784/10 in float64 |
| `reward-fraction-1h` | MISMATCH (semantic) | MISMATCH (semantic) | Unchanged | rewardProgress exact 375/98: Frontier **float arithmetic**, 1 ulp from the nearest double |
| `power-boundary-24h` | not in /1 | PASS | new in /2 | none, but **retired**: HQ 1 with Mine 3 is not a reachable base (see below) |
| `warehouse-boundary-24h` | not in /1 | PASS | new in /2 | none, but **retired**: a Warehouse 2 under HQ 1 is not buildable |
| `warehouse-boundary-tundra-24h` | not in /1 | MISMATCH | new in /2 | crystal 1133.96: **representation**. Cap rise after the cap had bound: exact |

So the three verdicts that changed (PASS → MISMATCH) changed **only** because /2 stopped rounding Frontier's doubles. No verdict changed because of a simulation error.

## Representation versus actual errors

| Class | Where | Size | A simulation error? |
|---|---|---|---|
| Representation | stocks with rates that are not binary fractions (tundra 6.272, 0.784 per minute) | within ½ ulp; residuals 6.8e-15 at 416.32 and 3.6e-14 at 1133.96 | **No.** Same number, float64 cannot hold it |
| Float arithmetic in Frontier | `rewardProgress` when the mine fills inside the window | 1 and 26 ulp (≈ 1.2e-14 at 2.5) | **Frontier-side rounding**, not a rule difference. The exact rules give 5/2 and 375/98 |
| Engine against exact rules | none | 0 | **None found** |
| Frontier against exact rules, beyond float error | none | 0 | **None found** |

Whether a 26-ulp shortfall in reward progress could ever cost a player a roll depends on how rolls are spent (`floor` of progress). That is **OPEN**: it is not assessed here, and it would be a game decision.

## Outcome correctness: the two retired experiments

`buildBlocker` (the game's own rule) requires a Headquarters and forbids any building above the Headquarters' level. Two pinned /2 PASS runs break it:
- `power-boundary-24h`: HQ 1 with Mine 3;
- `warehouse-boundary-24h`: building Warehouse 2 under HQ 1.

Their arithmetic is exact (the oracle agrees on every field), but they are **not game states**. They are retired; their runs stay in the pinned folder as evidence.

A test now requires every experiment to pass the Headquarters rule; it failed first on exactly those two. The replacements obey it.

## Current set (`36ecd5b`): boundaries and long horizons

| Experiment | Tests | Result | Discriminates? |
|---|---|---|---|
| `power-boundary-hq2-24h` | efficiency 1/2 → 1 at +20 h (Power Plant 1 under HQ 2), plains richness 25 | **PASS** 14/14 | crystal 420. No boundary: 360; new rates throughout: 500 (cap) |
| `warehouse-boundary-hq3-24h` | cap 1100 binds, Warehouse 2 at +20 h raises it to 1500 | **PASS** 14/14 | crystal 1340. No rise: 1100; new cap throughout: 1440 |
| `long-7d` | 7 days, crystal never reaches the cap | **PASS** 14/14 | crystal 1260 (= 0.125 × 10080) |
| `long-boundary-7d` | 7 days, Mine 2 completes on day 7 | **PASS** 14/14 | crystal 1440. No boundary: 1260; new rate throughout: 1900 (cap) |
| `long-30d` | 30 days, crystal never reaches the cap | **PASS** 14/14 | crystal 1080 (= 0.025 × 43200). The rate 0.025 is not a binary fraction, and Frontier's product still lands exactly on 1080 |
| `construction-boundary-24h` | Mine upgrade at +5 h | PASS 14/14 | weak (all stocks at the cap) |
| the six MISMATCH runs (four representation-only on the tundra base, two reward-progress) | as above | MISMATCH | classified as above; unchanged |

**Long-horizon parity holds at 7 d and 30 d.** Frontier's `settle()` is one multiplication per segment, so its float error does not grow with the horizon. The engine's 720 hourly steps over 30 days stay exact.

## Added after this comparison (`a570667`)

`power-underpowered-1h` closes a gap that an independent review found: no experiment had a Power Plant while power was short, so a rule
that wrongly scaled fuel by efficiency would have gone unnoticed. Result: **PASS** 14/14, iron 825, fuel 240, crystal 103.125,
food 773.4375, research 309.375. The oracle agrees with both sides on every field. The other 12 are unchanged.

## Not claimed

- **Rates and caps are inputs to the engine.** Frontier's `ratesPerMinute` and `capacityOf`, including power efficiency, are passed as data, so parity does not test those formulas. The oracle does recompute them exactly from the source literals, and agrees.
- **Reward progress reaches its cap (6) in every 24 h and longer run.** Partial reward across a boundary is not yet tested.
- **One construction per window, on the hour grid.** Sub-hour instants are refused. Several constructions in one window are not modelled.
- **The 30 d experiment uses richness 5.** A reachable base that stays below the cap for 30 days needs a very low rate. INFERRED, by a hand search over levels within the HQ rule and integer richness: no reachable base keeps a stock below the cap for 30 days with rates that are exact binary fractions.
- **Synthetic bases only.** No player, plot or database row was read.
