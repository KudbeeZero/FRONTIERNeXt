# Gameplay engineering sprint (Claude, 2026-12-22)

Codex held the application checkout throughout, so **no application source was changed**. Everything below is executable work outside the app: a candidate modifier engine, failing-first regression suites run against the **real** game code where it is importable, simulations, ready-to-apply patches, real-Postgres verification of Codex's Genesis migration, and browser evidence. Audited against `main` `c1dae3d` (read-only snapshot) and Codex's committed Genesis objects.

## 1. Executive summary
- **Wave 1 defects reproduced, with failing-first tests:** today's code fails **9 of 9** defect tests (sabotage, EMP, Data Centre, battle forecast, siege splash) and **4 of 5** drone tests; the candidate implementations pass **19/19** and **5/5**. Two parity tests prove the candidate engine reproduces the real server exactly before any rule changes.
- **Authoritative modifier engine:** `candidate/modifiers.ts` — one pure module for mining yield, cooldown, storage, defence, attack, win probability, timed effects, caps, a player-readable breakdown and evidence-based repair of legacy plots. Integration-ready for `shared/`.
- **Simulation of the owner's balance decisions:** the corrected 30-day simulation shows today's uncapped upgrades let a greedy player mine ~27× more iron than under the proposed caps (storage-clamped at ~800 per mine, not unbounded — earlier claim corrected), and repeated sabotage today traps a plot at ×6.6; under the proposal, output is stable and sabotage costs ~4% with no permanent loss.
- **Genesis (Codex) independently verified:** engine 17/17, fixtures 16/16 incl. Guardian; migration 0019 **17/17 on a real disposable Postgres**. Gaps named (DbStorage path untested on Postgres, end-to-end privacy probe pending a separate build, ownership-transfer question).
- **UI:** Escape-closes-terminal patch ready; the mobile duplicate-panel fix was **withdrawn** after evidence showed the naive deletion would remove the only plot card for owned plots; correct fix documented. Pixelation cause measured (1536×1024 albedo ≈ 6 texture pixels per plot).

## 2. Actual executable work completed
| Work | File | Result |
|---|---|---|
| Candidate modifier engine | `candidate/modifiers.ts` | used by every suite below |
| Wave 1 regression suite (real code + transcriptions) | `candidate/wave1.regression.test.mts` | current 2 pass / 9 fail; candidate 19/19 |
| Drone lifecycle + suite | `candidate/drones.ts`, `candidate/drones.regression.test.mts` | current 1/5; candidate 5/5 |
| 30-day economy simulation | `candidate/economy-sim.mts` | `results/economy-sim.txt` |
| Upgrade examples with breakdowns (+ real `shared/territory.ts`) | `candidate/examples.mts` | `results/examples.txt` |
| Escape patch | `candidate/patches/01-escape-closes-terminal.diff` | `git apply --check --ignore-whitespace` clean on `main` |
| Genesis engine tests vs integrated module | `CLAUDE_GENESIS_ACCEPTANCE/*.test.mjs` (`GENESIS_ENGINE`) | 17/17 (`results/genesis-engine-3b2fc97.txt`) |
| Genesis migration on real Postgres | `CLAUDE_GENESIS_ACCEPTANCE/genesis-postgres.verify.mjs` | 17/17 (`results/genesis-postgres.txt`); disposable DB dropped |
| Matrix reconciliation | `FRONTIER_GAMEPLAY_MATRIX_RECONCILIATION.md` | GI-04 and GI-16 corrected with evidence |
| Browser capture (non-mutating) | `FrontierEvidence/2026-12-22-sprint/` | 2 screenshots + Escape check |

How to rerun (Windows PowerShell): set `FRONTIER_SRC` to an `artifacts/frontier-al` tree that has `node_modules` (the sprint used a `main` snapshot with a read-only junction to the checkout's packages), set `IMPL=current|candidate`, then
`tsx --tsconfig $FRONTIER_SRC/tsconfig.json --test wave1.regression.test.mts` in `candidate/`.

## 3. Bugs reproduced (failing-first, with the failing message)
| Defect | Evidence of today's behaviour |
|---|---|
| Battle forecast defender power (real client vs real server) | "volcanic d2 + turret L2: forecast 96 vs server 169" |
| Battle forecast win chance (real client vs real server, 4,000 seeds) | "plains d3, weak: shown 40% vs server 0%" |
| Sabotage loses upgrades on expiry (transcribed `db.ts:1782`, `debuffCleanup.ts:51-55`) | "×2.4 → 2" |
| Repeat sabotage compounds permanently | "2× → 0.5" |
| EMP over-/under-restores (`db.ts:1759`, `debuffCleanup.ts:40-44`) | defence 1 → 3 after expiry; 5 with 2 EMPs → 3 |
| Data Centre double application (`db.ts:1376`) | "L3 = +30%" |
| Siege splash misses neighbours (`db.ts:1764-1777`) | nearest plots not hit when not in the first 500 rows |
| Drones charge with no target; no report ever; invented numbers; 5 drones lock recon forever | 4 drone tests fail on the transcription of `db.ts:1824-1870` |
| Desert crystal rounds to 0 every mine (both rule sets) | `results/economy-sim.txt` |

## 4. Bugs corrected
In candidate code, not yet in the application (checkout owned by Codex): every defect in §3 has a passing candidate implementation. Application changes wait for the checkout release (see §12).

## 5. Failing-first regression tests
`wave1.regression.test.mts` (11 shared tests + 8 candidate-only) and `drones.regression.test.mts` (5). The two **parity** tests use the real `resolveBattle` and `resolveBattleFromPowers` and must pass for both implementations; they do. The forecast tests import the real `client/src/lib/battlePlanner.ts`. Database-transaction logic (sabotage, EMP, Data Centre, siege, drones) is a labelled transcription with file:line, because `db.ts` transactions cannot run without a database; when the checkout is free these become `db.ts`/`mem.ts` tests in the app.

## 6. Before-and-after numbers
| Scenario | Today | Candidate / proposed |
|---|---|---|
| Win chance, 100 attack vs 110 defence | shown 48% | real 5% (shown = real) |
| Win chance, 100 vs 90 | shown 53% | real 95% |
| Mountain turret L2 defence power | 182 (counted twice) | 168 (once) |
| Data Centre L3 | +30% | +15% |
| ×3.0 plot sabotaged then expired | ×2.0 forever | ×3.0 (grandfathered) |
| ×1.0 plot sabotaged 3× | ×0.25 forever | ×1.0 |
| 30 days greedy, plains | 3.75M iron, ×1714 multiplier, per mine ~800 (storage) | 138k iron, ×2.0, per mine 28 |
| 30 days, 4 sabotages/day | stuck at ×6.6 | ×2.0, −4% output |
| Mountain plot, max upgrades + DC L3 + satellite + sabotage | — | 38 iron, with the line-by-line breakdown in `results/examples.txt` |

## 7. Cinematic gameplay screenshots
- `C:\Users\domin\Documents\FrontierEvidence\2026-12-22-cinematic\` (earlier today): orbit, five descent frames, close-up, return, mobile.
- `C:\Users\domin\Documents\FrontierEvidence\2026-12-22-sprint\sprint-m-01-commander-focus.png`, `sprint-m-02-owned-plot.png`.
- Findings and fixes: `FRONTIER_CINEMATIC_REVIEW.md` (C1–C9). New this sprint: the planet albedo is 1536×1024 for the whole globe (~0.23°/pixel; a plot is ~1.4° → ~6 pixels across), which is the measured cause of close-range pixelation. Recommended fix: a distance-faded procedural detail layer in the existing terrain shader (`GlobeTerrain.tsx:32-122`), not a bigger texture (GPU memory on phones).
- **Escape:** with focus in the terminal input, Escape leaves the terminal open (confirmed; `TacticalTerminal.tsx` has no key handler). My second Escape check was invalid — the click used to move focus landed on the COMMANDER button and toggled the terminal — and is not counted.
- **Not captured, by rule:** mining, collection, construction and upgrade feedback require clicking actions that change the test player's resources; the sprint rules forbid balance changes, so they were not performed. Incoming-attack alerts need an attack. Both remain pending.

## 8. Mobile findings
- Owned plot via Commander: one card only (`ParcelHUD` with EXTRACT / DEVELOP); the bottom sheet stays collapsed (`sprint-m-02`).
- Unclaimed plot tap: two panels for the same plot (`cine-m-01`) — `PlanetGlobe.tsx:443-462` (mobile `ParcelHUD`) plus `SelectedPlotPanel.tsx:398` (`MobilePlotSheet`). Fix: show the mobile `ParcelHUD` only while the sheet is closed (lift `showMobileSheet`, `GameLayout.tsx:218`). Deleting `ParcelHUD` would leave owned plots without a card — patch withdrawn.
- Top of screen: the mission card overlaps the ASCEND opt-in banner and two status chips ("…LOW · 5m", "ATK COOLDOWN · 2m"); the floating document button overlaps another floating button.
- Close-range terrain pixelation is stronger on mobile (higher device pixel ratio).

## 9. Commander Genesis independent review
See `CLAUDE_CODEX_GENESIS_COORDINATION.md` → "Claude independent review". Verified: five archetypes, 500-point budget and 10–90 bounds (17 tests, 10,000 generations), Guardian alias, deterministic generation (16/16 fixtures, prototype parity), no seed in responses (mapper whitelist; DB read columns), no generation on read (only on `POST …/genesis`), no active modifiers, session-only identity, one-time creation under concurrency (**real Postgres**, database level). Not yet verified: `DbStorage` path on Postgres, HTTP privacy probe and two-player isolation through a running build, ownership transfer behaviour.

## 10. Remaining integration blockers
1. Checkout owned by Codex (Genesis A–C); Wave 1 repairs cannot be applied until it is released.
2. PR slots: #302 and #314 open (2/2); Genesis has the next slot.
3. #314 awaits the owner's playtest; the running game must keep its build, so no app build can be served for browser verification of new code.
4. Disk: 1.6 GB free on C: — app builds and recordings need space first.

## 11. Exact files created and modified (this sprint)
Created: `candidate/modifiers.ts`, `candidate/wave1.regression.test.mts`, `candidate/drones.ts`, `candidate/drones.regression.test.mts`, `candidate/economy-sim.mts`, `candidate/examples.mts`, `candidate/package.json`, `candidate/patches/01-escape-closes-terminal.diff`, `candidate/patches/README.md`, `candidate/results/*.txt` (8), `CLAUDE_GENESIS_ACCEPTANCE/genesis-postgres.verify.mjs`, `FRONTIER_GAMEPLAY_MATRIX_RECONCILIATION.md`, this report, two screenshots under `FrontierEvidence/2026-12-22-sprint/`.
Modified: `CLAUDE_GENESIS_ACCEPTANCE/engine.acceptance.test.mjs` and `genesis-service.contract.test.mjs` (engine path configurable via `GENESIS_ENGINE`), `CLAUDE_CODEX_GENESIS_COORDINATION.md` (review section), `CLAUDE_CHECKPOINT_2026-12-22.md`, `FRONTIER_BALANCE_SCENARIOS.md` and `FRONTIER_GAMEPLAY_TRUTH_MATRIX.csv` (storage-clamp correction, desert rounding).
Application source, the checkout, branches, PRs, databases (other than one disposable database, created and dropped), wallets and LocalNet: **not modified**.

## 12. Recommended implementation and PR sequence (after Genesis)
1. **PR A — timed debuffs** (sabotage, EMP): `shared/modifiers.ts` (from the candidate, mining + defence only) called by `db.ts` and `mem.ts`; cleanup job only clears timers; legacy repair via `deriveFactsFromLegacy` as a reviewed one-off with a dry-run report first. Tests: the Wave 1 suite moved into the app.
2. **PR B — Data Centre current-level + yield caps** (5 upgrades, ×2.5, ×4, grandfathering).
3. **PR C — battle forecast = server** (planner calls `battlePowers` + exact `winProbability`; structures counted once, owner decision applied to the server in the same PR, with replay compatibility: recorded battles keep their stored powers — `resolveBattleFromPowers` already resolves from the snapshot).
4. **PR D — drones** (refuse-before-charge, lazy completion from real target facts, limit counts only drones in flight). Financial review of the charge path.
5. **PR E — UI:** Escape patch; mobile single panel (lift state); banner queue.
6. **PR F — breakdown display** in plot card, mining toast and War Room.
7. Then the dormant mechanics, one PR each, behind their balance simulation.

## 13. Outstanding owner decisions
1. Legacy plots flagged `needsReview` (multiplier not decomposable into whole upgrades, e.g. ×0.5): restore to the nearest whole-upgrade value, or leave until evidence (event history) is found?
2. Defence level cap: structures today lift defence above 10; keep uncapped or cap at 10 under the new rules?
3. Genesis and Commander transfer: does a seeded profile follow the Commander to a new owner?
4. Early-adopter perks: what counts as "verified" eligibility (parcels owned on a date, from which record)?

## 14. Three highest-impact improvements to gameplay
1. **Truthful battle forecasts** (PR C): players currently see ~50% for fights they will almost certainly win or lose; exact odds with a breakdown turn attacks into decisions.
2. **Stop permanent damage** (PR A): sabotage and EMP currently destroy or grant stats forever; timed effects make hostile actions fair and reversible.
3. **Visible, explained production** (PR B + F): capped, honest yields with a line-by-line breakdown replace invented plot-card numbers and the runaway upgrade loop.
