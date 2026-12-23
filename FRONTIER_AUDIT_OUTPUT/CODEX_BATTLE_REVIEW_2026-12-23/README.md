# FRONTIER Battle Command Lab review — 2026-12-23

## Scope and checkout

This is an independent audit of the existing battle lab and the current battle preview. No application source, shared candidate, or existing lab file was edited. The only new files are this report and `reproduce-standalone-morale-drift.cjs` in this directory.

The review ran on local branch `feat/commander-genesis-unit-a` at `1fe9735`. The working tree already contained other Genesis, AI simulation, battle candidate, and coordination changes; those were preserved.

## Current server mechanics (verified in source)

`artifacts/frontier-al/server/engine/battle/resolve.ts:31-45` computes attack power from troops, iron, fuel, and `commanderBonus`, then applies morale once. `shared/schema.ts:790-792` sets `MORALE_ATTACK_PENALTY` to `0.15`. The profile adapter at `server/engine/battle/profileAdapter.ts:351-360` folds crystal into the legacy commander bonus as `crystal * 1.2`; it applies the defender radar multiplier to attacker inputs. Crystal is therefore counted once in the live resolver.

The live resolver calculates defense as `(defenseLevel * 15 + qualifying improvement levels * 5) * biomeMod`, then applies the 20% orbital hazard reduction (`server/engine/battle/resolve.ts:52-81`; constants in `server/engine/battle/tuning.ts:20-28, 34-59, 71`). It then applies deterministic seeded variation in the ±10% range and compares adjusted attacker power with defender power. A battle is not resolved as a probability percentage.

Existing server tests pin relevant behavior:

- `server/engine/battle/resolve.spec.ts:79-85`: morale reduces power exactly once at an identical seed.
- `server/engine/battle/profileAdapter.spec.ts:146-158`: crystal is folded into the legacy attack input once and remains separately identified in the profile modifiers.

## Reproduced standalone lab defect

`FRONTIER_AUDIT_OUTPUT/BATTLE_COMMAND_LAB/BATTLE_COMMAND_ENGINE.js:43` uses a stale 25% morale penalty. Its `computeAttackerPower` at `:280-283` applies that penalty, then `resolveBattle` calls the helper at `:314` and applies morale a second time at `:317-320`.

Reproduce from the repository root:

```powershell
node FRONTIER_AUDIT_OUTPUT/CODEX_BATTLE_REVIEW_2026-12-23/reproduce-standalone-morale-drift.cjs
```

Observed output (the script asserts these values):

```json
{
  "standaloneHelperWithMorale": 75,
  "standalonePreRandomAfterResolve": 56.25,
  "liveServerExpectedPreRandom": 85,
  "seededStandaloneFinalPower": 50.63,
  "finding": "standalone engine uses stale 25% morale and applies it twice in resolveBattle"
}
```

This is a defect in the standalone lab engine, not in the current server resolver. The audit script documents the mismatch and does not patch or replace the lab engine.

## Current and proposed prototype behavior

`FRONTIER_AUDIT_OUTPUT/PROTOTYPES/FRONTIER_COMBAT_LAB.html` keeps separate `computeCurrent` (`:606`) and `computeProposed` (`:661`) paths. The Current mode models 15% morale, building defense, biome defense, orbital reduction, and seeded ±10% resolution. It is still a simplified model: it has no defender-radar input, while the live profile adapter reduces attacker inputs by 10% when the target has radar. Proposed mode additionally applies defender Commander bonus. That bonus is **proposed**; the live resolver currently does not apply defender Commander bonus. The page itself describes this distinction at `:520-521`.

The prototype is a local, interactive HTML file, but I could not launch a controllable browser in this session. The computer-use runtime failed twice with the exact message `failed to write kernel assets: The system cannot find the path specified (os error 3)`. Therefore the UI controls, overflow, responsiveness, and visual output have not been re-checked; no new screenshots or video were captured.

## Application preview parity finding

`artifacts/frontier-al/client/src/components/game/CommanderPanel.tsx:240-243` calculates attacker power from the resource and Commander values, but its defender preview uses only `defenseLevel * 15 * biomeMod`. It omits qualifying defensive improvements and orbital hazard. The preview also does not apply the live morale debuff or target-radar reduction to attacker inputs. Its displayed “win chance” is a clamped power ratio, not the resolver's seeded ±10% outcome calculation.

Example from the current server formula: a level-2 mountain plot with one level-1 fortress has server defender power `(2*15 + 1*5) * 1.4 = 49`; the panel preview shows `2*15*1.4 = 42`. The panel is a preview and does not change resolution, but the displayed defense and win estimate can mislead players unless the missing factors are included or the estimate is clearly labeled.

## Simulation-only content

The standalone engine declares objective, defense-response, and battle-phase arrays (`BATTLE_COMMAND_ENGINE.js:181-215`). They are exported as lab data; this review found no path that makes those declarations authoritative in the live resolver. The standalone file also defines `dnaModifier` at `:142`, but it is not used by the engine's battle path. Treat these as lab/proposal material. No Genesis DNA modifier is active in the verified battle formula.

`BATTLE_BALANCE_RESULTS.csv` is simulation output. Its rows do not establish parity with current live code, and should not be presented as server acceptance evidence on their own.

## Reliability checks run

Commands were run sequentially from `artifacts/frontier-al`:

1. `$env:COREPACK_ENABLE_DOWNLOAD_PROMPT='0'; corepack pnpm exec vitest run --config=vitest.server.config.ts --configLoader=runner server/engine/battle/profileAdapter.spec.ts` — **1 file passed; 30 tests passed**.
2. `$env:COREPACK_ENABLE_DOWNLOAD_PROMPT='0'; corepack pnpm exec vitest run --config=vitest.server.config.ts --configLoader=runner server/engine/battle/resolve.spec.ts` — **1 file passed; 8 tests passed**.
3. `node FRONTIER_AUDIT_OUTPUT/CODEX_BATTLE_REVIEW_2026-12-23/reproduce-standalone-morale-drift.cjs` — **exit 0**, mismatch reproduced and asserted.

No application source or application test was changed. No full server/client suite was run for this audit.

## Priority recommendations

1. Bring the standalone battle engine's morale constant and application in line with the live server, then add a parity case that covers morale and a fixed seed. Until then, label its balance CSV as stale/non-parity evidence.
2. Align the CommanderPanel defense preview with server defense inputs and show the random-factor uncertainty or label its ratio as an estimate. Acceptance cases should cover a defensive building, a biome, and an orbital hazard.
3. For a future personalized Battle Command Lab, keep tactical choices and Commander dialogue explicitly simulation-only until each decision maps to verified game state and a reproducible battle snapshot. Build replay from the authoritative inputs, modifiers, seed, and resolution log; do not infer historical facts from a cosmetic narrative.

## Still unverified

- Browser rendering and interaction of either HTML prototype, including desktop/mobile behavior and visual evidence.
- Real end-to-end `deployAttack` outcomes for this checkout, battle persistence/replay fidelity, and multiplayer battle presentation.
- AI-versus-AI balance, wider economy interactions, and any proposed Commander combat effects.
- Security harness behavior (intentionally not expanded or re-run during this battle review).
