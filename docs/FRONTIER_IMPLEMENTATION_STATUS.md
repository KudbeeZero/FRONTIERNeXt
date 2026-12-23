# FRONTIER — Implementation status

> What is actually where, as of **2026-12-23, `main` @ `4926464`**. The plan is
> [FRONTIER_MASTER_ROADMAP.md](./FRONTIER_MASTER_ROADMAP.md); known debt is
> [FRONTIER_TECHNICAL_DEBT.md](./FRONTIER_TECHNICAL_DEBT.md). Update this file whenever something reaches `main`.

## How to read the status

| Status | Meaning |
|---|---|
| **VERIFIED ON MAIN** | On `main`, with tests and browser evidence recorded at merge (local stack, not production). Not re-checked after every later merge; the acceptance journeys do that. |
| **MERGED BUT UNVERIFIED** | On `main`, but no browser or end-to-end evidence for the merged code. |
| **INTEGRATION ONLY** | Committed on the local `integration/consolidated-20261223` branch, never merged. |
| **ACTIVE PR** | An open PR, or a pushed branch queued for one of the two PR slots. |
| **PROTOTYPE ONLY** | A standalone lab or prototype, not wired into the game. |
| **DESIGN ONLY** | A document, no code. |
| **BROKEN** | On `main` and known to be wrong. |
| **NOT STARTED** | Nothing exists. |
| **BLOCKED** | Waiting on an owner decision, another agent or an external dependency. |

A prototype, a document or a unit test alone never makes a feature VERIFIED. "Verified" always
means the local stack, never production. Nothing has been deployed since 2026-12-20.

How this was checked: merged PR list (#303–#328), file and test presence on `origin/main`, the
integration ledger in Kilo's `DASHBOARD_INTEGRATION_INVENTORY.md` (stash@{0} in the shared checkout),
and each integration commit's own test files looked up on `main`.

## Feature status

### Engineering and verification

| Feature | Status | Evidence / PR | Remaining verification |
|---|---|---|---|
| Local-first gate `pnpm verify:quick/full/release` | ACTIVE PR | #329 @ `4a4c189`, `verify:full` PASS (421 s) | Manual CI run; merge |
| CI on demand only (`workflow_dispatch`) | ACTIVE PR | #329 | — |
| Full DB suite locally (`test:db:local`) | ACTIVE PR | #329: 11 files pass (54 tests), incl. lifetime mined totals | — |
| Test guard against hosted databases | VERIFIED ON MAIN | #304 | — |
| TypeScript 7 migration | BLOCKED | Kilo, branch `feat/typescript-7-migration` (shared checkout) | Kilo's results; shared `node_modules` no longer matches the lockfile |

### Entry, panels and dashboard

| Feature | Status | Evidence / PR | Remaining verification |
|---|---|---|---|
| Shared panel system: detachable/resizable windows, Escape stack, mobile resource strip | VERIFIED ON MAIN | #324 | — |
| Wallet-free entry recovers stale, expired and foreign sessions | INTEGRATION ONLY | `aad5243` (17 client tests) | Port to `main`, browser entry scenarios |
| Self-hosted UI fonts (no Google requests) | INTEGRATION ONLY | `12f4e2f` | Port; network check |
| Boot overlay steps aside once the game renders | INTEGRATION ONLY | `87ecf25` | Port |
| Game socket answers only `/ws`; HMR socket uses page host | INTEGRATION ONLY | `5adb12d`, `f38eed5` | Port |
| Escape closes the Commander terminal from its input | INTEGRATION ONLY | `653cec0` | Port |
| One plot card on phones | INTEGRATION ONLY | `2041432` | Port; phone check |
| No chain lookups/log queueing for the wallet-free player | INTEGRATION ONLY | `8198a46`, `e361ffa` | Port |
| Objective ("rival outpost") banner retired | ACTIVE PR | branch `feat/retire-objective-banner` @ `f629430`, tests fail-first | Browser before/after; PR slot |
| Five-destination navigation rail | NOT STARTED | Directive only | — |
| Actionable notification centre | DESIGN ONLY | `BATTLE_NOTIFICATION_DESIGN.md` (Battle Command Lab) | — |
| Tablet layouts | NOT STARTED | — | — |

### Economy, base and mining

| Feature | Status | Evidence / PR | Remaining verification |
|---|---|---|---|
| Base Management is the one place to mine (per-plot Mine retired for humans) | VERIFIED ON MAIN | #327 | — |
| Rare minerals and loot boxes from base collection | VERIFIED ON MAIN | #326; Postgres test: paid once, repeat pays nothing | — |
| Empire production overview, Collect all | VERIFIED ON MAIN | #328 (`1de7f98`), desktop + phone screenshots | — |
| Lifetime mined totals updated by base collection | ACTIVE PR | test in #329 (Postgres) | — |
| Base production honours the plot yield upgrade | VERIFIED ON MAIN | #325 | — |
| One upgrade rule; Base Management the only place to buy | VERIFIED ON MAIN | #322 | — |
| One pending-ASCEND figure; rate labels match payment | VERIFIED ON MAIN | #323 | — |
| Legacy per-plot stock still collectible | MERGED BUT UNVERIFIED | #327 kept the collect path | Browser check with an old save |
| Electricity consumption and storage limits | MERGED BUT UNVERIFIED | Living Territory (#298) | Server vs advertised values |
| Subplot bonuses | BROKEN (reported) | Owner report: inactive bonuses | Reproduce first |
| Extraction Complex specialisation branches | NOT STARTED | — | — |
| Player-readable resource history | NOT STARTED | Server records `base_reward_history` (#326) | UI |

### Commander

| Feature | Status | Evidence / PR | Remaining verification |
|---|---|---|---|
| Commander answers six questions, terminal, Show on Globe | VERIFIED ON MAIN | #309–#312, #314, #321 | — |
| Commander Genesis A–E (DNA, doctrine, sealed identity, portraits) | INTEGRATION ONLY | `ad7c39c`, `6126a20`, `26b63b2`; Kilo/Codex follow-ups `3b2fc97..1fe9735` and stash@{0}. 11 of its 12 test files are not on `main`. | Reconcile the two lines, port, Postgres + browser |
| Free Commander mint on LocalNet | BLOCKED | `644d004`, financial hold | Owner + financial review |
| Commander progression, memories, service record | DESIGN ONLY | Vision paper | — |

### War and AI

| Feature | Status | Evidence / PR | Remaining verification |
|---|---|---|---|
| Exact server battle forecast in War Room planner | VERIFIED ON MAIN | #316 | — |
| Exact Sub-Parcel Strike forecast; troops paid for | VERIFIED ON MAIN | #317 | — |
| Battle replay viewer | MERGED BUT UNVERIFIED | `BattleWatchModal`, replay DB test passes | Browser |
| Incoming-threat alert panel | NOT STARTED | Globe reticle only | — |
| AI factions expand, build, fight, recover; expeditions | VERIFIED ON MAIN | #318–#320 | — |
| Human-player protections (configurable, off by default) | VERIFIED ON MAIN | #320 | — |
| Battle Command Lab | PROTOTYPE ONLY | #315 docs on `main`; HTML/engine queued on `docs/battle-lab-prototype-files` @ `6801669` (known defects listed) | — |
| Campaigns, standing orders, occupation, defensive orders | DESIGN ONLY | Battle Command Lab docs | — |
| Cinematic deployment / battle on the globe | NOT STARTED | Camera exists (`GlobeCinematicCamera.tsx`) | — |
| Public faction activity log | BROKEN (players cannot see it) | Admin-key route only | Public read model |

### Planet

| Feature | Status | Evidence / PR | Remaining verification |
|---|---|---|---|
| Clouds, atmosphere, bases, orbital props | VERIFIED ON MAIN | live globe | — |
| Terraform | MERGED BUT UNVERIFIED | `/api/plots/:id/terraform` | Browser |
| 3×3 subplots | MERGED BUT UNVERIFIED | `/api/plots/:id/subdivide` | Browser |
| Day/night, weather, roads, construction animations | NOT STARTED | — | — |
| Personal Reality Engine | DESIGN ONLY | `DEVELOPER_VISION_PAPER.md` (stash@{0}) | — |

### Financial (isolated)

| Feature | Status | Evidence / PR | Remaining verification |
|---|---|---|---|
| Plot mint financial correctness | ACTIVE PR, BLOCKED | #302, merge conflicts, `/mainnet-gate` CONCERNS earlier | Independent review, owner |
| ASCEND transfer queue DB tests | BLOCKED | `transferQueue.db.spec.ts` runs only on a dedicated harness | Financial test environment |
| Commander NFT ownership, treasury, royalties | NOT STARTED | — | Financial milestone |

## Not reconciled

- **Todoist.** No Todoist connector is available in this session, so tasks there were not read or changed.
- **Kilo's working documents** live in stash@{0} of the shared checkout and are not on `main`.
