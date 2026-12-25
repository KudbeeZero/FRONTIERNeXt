# FRONTIER AI Civilization Engine — implementation plan

> **Status: partly built (2026-12-25).** Built so far: shadow-mode governance (#345, off by default),
> faction membership history (#346, records joins and leaves), the dev enemy tool (#347, dev-only, gated)
> and the drill guard (#348, a test); see the status paragraph in §5. Nothing else in this file is active.
> Every number marked
> *pilot* is a proposal for a LocalNet experiment, not a live game rule. The roadmap entry is
> [Phase 27](./FRONTIER_MASTER_ROADMAP.md); the baton is [HANDOFF.md](./HANDOFF.md). Rules that
> govern PRs, gates and coordination stay in [PR_RULES.md](./PR_RULES.md) and win over this file.

## 1. Goal and non-goals

**Goal.** The four AI factions behave like economically accountable civilizations: they earn what
they spend, buy their military assets, obey cooldowns and protections, can choose to do nothing, and
leave an auditable record of every decision — while remaining entertaining and never crushing a
small human population.

**Non-goals (this plan never does these).** Change player ownership, balances or history; touch
#302 or the financial hold; create wallets or issue tokens for AI; spend money; write to a hosted
database; transfer or destroy an NFT; publish private research; let an LLM authorize an action.

## 2. Verified baseline (do not trust older docs over this)

### 2.1 Live census (read-only `GET /api/game/state`, local stack, 2026-12-25 00:34 UTC)

| Faction | Parcels | ASCEND | Iron | Fuel | Crystal | Officers |
|---|---:|---:|---:|---:|---:|---:|
| NEXUS-7 | 1,132 | 0 | 9,531 | 1,645 | 1,715 | 0 |
| SPECTRE | 1,102 | 0 | 2,259 | 6,141 | 1,661 | 0 |
| VANGUARD | 117 | 0 | 2,272 | 375 | 1,755 | 0 |
| KRONOS | 85 | 0 | 5 | 568 | 2,632 | 0 |

25 players (21 human, 4 AI); 2,452 of 21,000 parcels owned; AI hold 2,436 (11.6%); humans hold 16
across 2 accounts. The directive's historical baseline said 2,449 owned; an earlier local database
snapshot of mine said 2,179. These differ and are **not reconciled** — Phase A resolves them.
Counts are a snapshot of the owner's playtest database, not a production figure.

### 2.2 Code facts (checked against `origin/main` `ef1e364`)

| Fact | Evidence (under `artifacts/frontier-al/`) |
|---|---|
| AI turns run only when `AI_ENABLED=true`; default cadence 120 s, floor 30 s; one in-process interval | `server/routes.ts:3366`, `server/util/backgroundIntervals.ts:14` |
| Each tick skips a faction ~60% of the time (`Math.random() > 0.4`) and uses `Math.random()` for choices, so runs are not replayable | `server/storage/ai-engine.ts:269,335,708` |
| AI attack cooldown 60 s; expedition cooldown 10 min; max 12 AI battles at once | `ai-engine.ts:105,120,107` |
| The cooldown, commander and concurrent-attack checks in `deployAttack` apply to **humans only**; AI limits exist only in the AI loop | `server/storage/db.ts:1608,1616,1625`; `mem.ts:865` |
| `commandAuthority` returns `canAttack: true` for any AI, regardless of Officers | `shared/personalCommander.ts:65-66` |
| Land cap is a share of the planet: 25% per faction (5,250 parcels), checked in `mayExpand` | `server/storage/ai-civilization.ts:39,133` |
| AI pays iron and fuel (attacks, builds, expansion); `ai-engine.ts` never references ASCEND (checked by search); no ledger rows were found in the files read | `ai-engine.ts:294,455,621` |
| A second AI loop exists in the in-memory store | `server/storage/mem.ts:1499` |
| Recovery timestamps are rebuilt from world history after restart | `ai-engine.ts:634` |

**Consequence for the pilot numbers.** The proposed 1,050-parcel individual cap (5% of the planet)
is below what NEXUS-7 (1,132) and SPECTRE (1,102) already own, so the rule "preserve existing
ownership, freeze expansion above the limit" applies to two factions on day one.

### 2.3 Stale or contradictory documents (to correct, not to follow)

| Document | Problem | Action |
|---|---|---|
| `FRONTIER_AGENT_REGISTRY.md` row 1 | says "every 20 s" and loop `routes.ts:~3062` | corrected in this PR |
| `HANDOFF.md` | "At `9dd10f7`"; pre-deploy line says migrations `0000`–`0018` (main has `0022`) | head line refreshed; migration line flagged |
| Root `CLAUDE.md` | says migrations `0000`–`0008`, tests "244/244" | out of scope here; flagged for the next docs sweep |
| `UPSTASH_AI_CIVILIZATIONS.md` | accurate on the cooldown gap; predates the AI-civilization plan | pointer added |
| `FRONTIER_MASTER_ROADMAP.md` Phase 25 | July 2026 queue; gameplay work since then is not in it | Phase 27 added; Phase 25 not reordered |

### 2.4 Phase B results, first pass (2026-12-25)

Labels: PROVEN = follows from code read; MEASURED = observed in the local playtest database; INFERRED = consistent with the data, refutable. Full report lives in the private research workspace; the facts below are about this repository's own code and a local database.

| Finding | Label | Effect on the plan |
|---|---|---|
| Two VANGUARD attacks (3.163 s apart) were **not** launched by the AI loop: 387 of 389 AI attacks have the loop's paired `ai_action` event; these two do not. The scheduler cadence is 120.013 s median, with no attack written after the next tick began, so duplicate scheduling and overlapping workers are not supported by the data | PROVEN / MEASURED | AI-01 must not assume a scheduler race |
| The only other code path that attacks as an AI is the dev tool `POST /api/dev/tools/enemy` (`server/dev/routes.ts:141`): it credits the AI +30 iron and +20 fuel, skips cooldown and Officer checks, and writes no record. It is the probable source of the two attacks; not proven (no request log) | PROVEN (path), INFERRED (cause) | AI-01 removes the AI-attacker path from the dev tool or gates it behind an explicit test flag |
| `AI_HUMAN_PROTECTION` defaults off. NEXUS-7 attacked OwnerTest 89 times (median gap 14 min); VANGUARD attacked a one-parcel account 43 times (its last parcel) | PROVEN (default), MEASURED | AI-02 is more urgent than the queue order suggests |
| The code never consults human faction membership (only "not your own account"), so an AI could attack a member of its own faction. Not observed: OwnerTest joined NEXUS-7 after the 89 attacks (retracted, see Phase C) | PROVEN (code) | same-faction rule needs a human-affiliation check, using membership at the time |
| Attack cooldown is written in a separate statement after `deployAttack`; expansion is charge, purchase and event as three statements; `guardInterval` has no re-entrancy lock | PROVEN | atomic commit and a tick lock are in AI-01 scope |
| No per-faction cap on attacks in flight (only 12 global); SPECTRE held 4 at once | PROVEN / MEASURED | a per-faction cap is a pilot parameter |
| AI expansion costs a flat 10 iron + 5 fuel, destroyed (no treasury, no ledger); AI purchase events say "for 0.1 ALGO" though no ALGO moves; AI mines with 0 buildings | PROVEN / MEASURED | AI-04 progressive cost, AI-06 ledger; mining rule must follow the base-only decision |
| AI buy about 370–590 parcels a day in total (five days of events); 19 of 21 human accounts are idle starter or test accounts, so the effective human population is about 1–2 | MEASURED | simulation must be calibrated to this, not to 21 humans |
| Each tick re-reads all 21,000 parcels (about 4 MB and 118–230 ms locally for 8 columns); reading only AI-owned parcels took 48 ms | MEASURED (local, partial columns) | AI-01 includes a cheaper tick; no purchase or paid service is needed |

**Pass 2 (same day).** The scheduler is regular: over AI actors only, 2,194 ticks, minimum gap 119.98 s, none under 100 s, so duplicate scheduling is excluded as a cause. No defender has won any of 385 battles because none could: the resolver's roll is ±10% (`RAND_FACTOR_MAX = 10`), a defender win needs attacker/defender power ≤ 1.111, and every observed ratio was at least 1.66 (an AI attack is 41 power; defenders were 13.5–21) — PROVEN for those 385, and no hidden AI combat bonus exists (`AI_FACTION_PRESETS` is unused). **Corrected in Phase C (below):** this is a property of the observed population, not of the rules, because every attacked parcel was at defence level 1. AI-versus-AI fighting began at 02:21–02:29 UTC on 2026-12-24, consistent with #319/#320 going live on a restart (INFERRED; the restart is not logged). AI start with a free home parcel and 150/100/25 resources (`seeder.ts`). Balance is therefore an owner decision, not just an AI-rules fix.

**Phases C and F (2026-12-25, candidate results; nothing approved or implemented).**
- *Defence is cheap (PROVEN, checked against the real resolver).* Two defence upgrades (100 iron + 50 fuel) take a plains parcel to power 45, which beats a 41-power AI attack in 20 of 21 rolls; a 51-power attack needs level 4. 99.5% of AI parcels and 14 of 16 human parcels are still at level 1, and the AI targets the weakest defence first (`ai-engine.ts:541`). So the earlier headline “defenders cannot win” is corrected to “defenders without built defence cannot win”; the lever is visibility and balance of defence upgrades, not an impossible fight.
- *Candidate rules, replayed on the 411 observed AI attacks (MEASURED as violations, not a forecast).* Nine rules (affiliated target, last plot, recovery shield, 60 s attacker cooldown, 2 in flight per faction, 12 global, affordability, 30-min human cooldown, 60-min loss recovery). Greedy replay of 411 observed attacks with protection on refuses 138 (human-protection rules 102, per-faction in-flight cap 35); with protection off it refuses 37. No observed attack hit a member of the attacker's own faction at the time, so that rule is preventive. Human protection stays an owner decision.
- *Atomic launch (MEASURED on a throwaway Postgres 16).* One guarded statement with a counter column held the in-flight cap exactly under 20 concurrent callers (25 of 25 rounds); the `count(*)` version overshot the cap in 25 of 25 rounds (cap 2 → 5 to 18). The counter column is a migration, so AI-01 needs owner approval for it.
- *Ledger (PROVEN in a model).* An exact BigInt double-entry hash-chained ledger passes 27 workspace tests including a 20,000-operation property test. AI books reconstructed from records: about 79% of AI purchases (1,965 of 2,476) happened before the expansion cost existed (#319); known sinks are small against stocks; implied income is a lower bound not yet cross-checked with the yield formula. Recommendation: no AI ASCEND emission by default (owner decision).
- Corrections to my own record: (a) I had reported that NEXUS-7 attacked its own faction member 89 times; that was wrong in time, because OwnerTest joined NEXUS-7 on 2026-12-24 08:49 UTC, after the last of those attacks (03:55 UTC), so the observation is **retracted** (the code gap stays: membership is never consulted). The second application session's census had it right. (b) An export bug that mislabelled affiliations was found and fixed before publication.

**Phase D (2026-12-25, decided by the lead under the owner's standing instruction; not activated).** PROVEN: today's per-faction 25% cap has no combined limit, so four factions may own all 19,736 buyable plots. SIMULATED (10 seeds, 7/30/90 days, measured rates): under today's rules NEXUS-7 hits its cap on day 19.2–19.4 and, with 20 newcomers a day, free land runs out on day 68.5–69.6 (2,184 human plots refused by day 90; 4,296 with income doubled). Decision: model D, human-first: combined AI ≤ 25% of buyable land, each faction ≤ 1,233 (freezes no one today), progressive cost 10/5 × (1 + ⌊plots/100⌋), keep 30/20, never below a 50% free-land reserve; 0 human refusals in every run. **Owner decisions (same day):** AI land is paced at most 6 plots per faction per day, 2 h apart (at most 24 a day for all AI, against about 512 today; simulated 90-day growth 2,481 → 2,752 with 0 human refusals), and the AI never touches subplots. Both are HARD RULES (CLAUDE.md, HANDOFF). Feeds AI-04/AI-05 (no migration needed).

**Phase G (2026-12-25, faction memory; candidate, not wired).** PROVEN: no table stores AI faction memory, and faction membership is kept only as current state (`player_faction_id`, `faction_joined_at`); joining resets the date and leaving sets both to NULL, so a human's faction for a past event is known only after their current join date and is otherwise **unknown** (never "none"). Model: memory is a set of incidents keyed `battle:<id>` (only battles the faction defended), score = Σ w >> ⌊age / 24 h⌋ with w = 16 (raid lost) or 4 (repelled); integers only, no clock or randomness. PROVEN and tested: order independence, idempotent re-ingestion, scores never rise without new incidents and reach exactly 0 after 120 h, pruning older incidents is lossless, restart equals replay, and score ≤ 2 × 16 × (most incidents in any 24 h). MEASURED (local playtest DB, read-only): 432 resolved battles, all attacker wins; 300 grievance incidents, 299 of them AI against AI; VANGUARD and SPECTRE already hold grievances against each other (124 and 52), so retaliation could lock them into a feud (INFERRED; Phase H tests it). Decisions for AI-08: memory only reorders targets that already passed `authorizeAttack`, with a capped weight; affiliation is recorded at the time of the event. Persistence needs an additive migration (owner decision 7 below).

**Owner decisions (2026-12-25):** approved an append-only `faction_membership_history` table (additive migration; exact membership at the time of any event) and the memory parameters (24 h half-life, 120 h horizon, weights 16/4).

**Phase H (2026-12-25, simulation lab; candidate).** The lab imports the production `shared/aiGovernance.ts` directly and records its SHA-256 in every result (re-run on the post-#345 rules: results identical), so every simulated attack and purchase passes the code the game will run. SIMULATED, territory (20 seeds × 4 populations × 90 days, measured rates): 0 rule violations; 0 human refusals at up to 20 newcomers a day; at 100 a day the planet fills with *human* demand while the AI stops at the 50% reserve. The cheap cohort (mean-field) model matches agent runs within 0.1% for factions limited by pacing or caps, but not for factions limited by resources (KRONOS −57% at 90 days), so it is used only for pacing and cap questions. SIMULATED, feuds (20 seeds × 14 days, 2-minute ticks, 10-minute battles as measured): the main cause of feuds is the deterministic choice of target (no memory: each faction sends 100% of its attacks to one target, as in the real log), and memory makes them mutual (13 → 20 runs of 20); capping retaliation changes nothing. A fatigue term (−0.05 per own attack on the same target in 24 h) ends feuds (0.7 vs 15 feud pair-days) and halves AI-on-AI attacks, but on its own it moved 251 attacks per 14 days onto humans, **all legal under the production rules with protection on**. Adding a human-first penalty (−0.5 on every human target) brought that back to 0. Candidate target choice for AI-07/AI-08: Phase E score + capped retaliation − fatigue − human-first penalty, applied only after `authorizeAttack`. OPEN: Phase E weights make attacks outscore expansion, so they need recalibrating against measured action shares before AI-07.

**Owner decision (2026-12-25):** approved the Phase H target-choice terms (fatigue 0.05, human-first penalty 0.5, retaliation capped at 4 lost raids' worth); see §8 item 9.

**Phase I (2026-12-25, experience; candidate).** PROVEN by reading every file on the path (`main` `cafaa11`): a missile drill (`MissileDrill` in `LiveWeaponLayer.tsx`) only builds a local shot and renders `WeaponScene`, and nothing it imports calls the network, a socket, a React Query mutation or a storage write; the only storage access is reading the drill on/off preference. A static guard (`artifacts/frontier-al/script/guards/missileDrillCosmetic.spec.ts`, server suite) checks the drill's body and walks its import graph; 3 tests, and a `fetch` planted one import deep fails it. Commander faction questions (AI-10) get a contract before they exist: answers come only from fixed templates over `battles` (and `faction_membership_history` for "while you were a member"), and every statement (A1) cites existing resolved battle ids inside a half-open window, (A2) is recomputable from those ids, (A3) is exactly the template's text, with no free text, (A4) names no human other than the viewer, and (A5) does not depend on input order. MEASURED on a 412-battle fixture: all five hold for every window and viewer; mutants that drop a source, name a human or shift the window boundary each fail. An LLM may only rephrase a statement shown alongside it, with a test that every number survives; the default is no LLM. OPEN: the AI-09 dashboard design.

Still open: the rest of `reconquest.ts` and `factionIdentity.ts`; the yield-formula cross-check; what limits troops per attack; the 12-21 13:16 human-attributed `ai_action` rows.

## 3. Lanes and ownership

| Lane | Default owner | Where | May write to |
|---|---|---|---|
| Research, policy, simulation, skills, MCP spec, founder paper | Codex (owner directive) | sibling workspace `testLM/FRONTIER_AI_CIVILIZATION/`, private local Git + verified bundle | its own workspace only |
| Application integration (AI-01 … AI-10) | Claude (sole application writer) | this repo, one PR at a time | repo, via PR_RULES |
| Simulation scale-out and performance | Kilo | research workspace | research only |
| Gameplay verification, playtest evidence | Claude 2 | `FRONTIER_PLAYTEST/` | evidence only |
| Owner decisions (numbers, economy, financial) | Owner | chat | — |

Rules: confirm current assignments before touching a file; the shared checkout stays on whatever
branch its writer chose; no new worktrees; no force-push; never edit another agent's folder or
stash. Private research is not copied into this repo — the
repo receives only sanitized, owner-reviewed integration specs.

## 4. Research workstream (phases A–I)

Order and dependencies. Phases A and B are the starting pair and run first, in parallel. Nothing
in the integration queue starts before its listed research exit criterion.

| Phase | Output (prefix = file in the research workspace) | Exit criterion | Feeds |
|---|---|---|---|
| A Live census | `01_*` census, roster, balances, territory | every player/faction reconciled: parcel owner IDs vs player arrays vs leaderboard vs faction totals; one observation timestamp; orphans listed | all |
| B Forensic engine audit | `02_*` forensics, action flow, rule-gap CSV, currency flow | all 25 directive questions answered with file:line; the VANGUARD attacks 3.163 s and 21.341 s apart traced to a demonstrable cause or marked unexplained | AI-01, AI-06 |
| C Military constitution | `03_*` | executable policy + authorization matrix + cooldown JSON; atomic-commit design | AI-01, AI-02, AI-03 |
| D Territorial constitution | `04_*` | cap, cost and reserve models compared (A–D); human-first reserve | AI-04, AI-05 |
| F Treasury | `06_*` | conservation identity holds exactly in tests; ASCEND question answered | AI-06 |
| E Four civilizations | `05_*` | identical legal baseline; personalities change only priorities; "do nothing" is a legal choice | AI-07 |
| G Memory | `07_*` | deterministic memory model; PostgreSQL authoritative | AI-08 |
| H Simulation lab | `08_*`, `src/`, `tests/` | seeded runs across populations and horizons; multiple seeds; hashes recorded; cohort model validated against agent-level runs | all |
| I Experience | `09_*` | missile drills stay cosmetic; Commander questions use attributable data only | AI-09, AI-10 |
| Skills, MCP spec, paper | `skills/`, `10_*`, `12_*` | eight skill files + registry; MCP spec labelled *proposed*; paper labels VERIFIED / MEASURED / SIMULATED / PROPOSED / UNVERIFIED | — |

Milestone discipline: commit each milestone in the research repo, create a Git bundle, record the
commit SHA, tree SHA and bundle SHA-256, restore into a temporary clone and run a representative
test there. A phase is not complete until that is done. Do not claim the economy is balanced from
a single seed; do not present simulated operating costs as invoices.

## 5. Integration queue (AI-01 … AI-10)

PR limits follow PR_RULES §1: two independent open PRs, or up to five as a stack. `#302` (financial
hold) holds one slot. No AI-xx PR opens before a slot is free and its research exit criterion is met.
Migrations through `0024` are on `main`; `0019` is reserved for #302; the next AI migration takes the
next free number (`0025` or later) at PR time.

**Status (2026-12-25).** Merged: #345 shadow mode, #346 membership history (`0024`), #347 dev enemy tool
gated and authorized (the dev-tool half of AI-01), #348 drill guard (invariant 15); test harness #349 and
#350 (database-suite time limits and temp-directory cleanup). Overlapping `verify:full` runs on one machine
made passing tests time out (measured: a timed-out test took 1.05 s alone and 5.35 s under load), so gate
runs go one at a time (#351, a machine-wide lock, merged). Order: **AI-02 step 1
first** (one source of truth for human protection, behind `AI_HUMAN_PROTECTION`; no migration), then
AI-01, because both touch `launchAttack`. AI-01 needs **no new table**: `deployAttack` already locks the
attacker row in one transaction, so the AI cooldown check and write and the in-flight caps (under one
advisory lock) move inside it, and AI launch options travel in a server-only parameter, never in
`attackActionSchema` (INFERRED until its 20-way concurrency test passes; if it cannot, a table returns as
an owner decision).

All behavior changes ship **behind a flag that defaults OFF** (e.g. `AI_POLICY_PILOT`), are enabled
only on LocalNet by the owner, and carry a failing-first test. Pilot numbers are config, not code
constants.

| Unit | Scope | Main files (verify before editing) | DB | Gate / lane | Depends on |
|---|---|---|---|---|---|
| AI-01 | One authorization function used by every AI attack; closes the AI bypass in `deployAttack` and the AI-attacker path in the dev tool; durable cooldown, unique operation ID, atomic commit, per-faction in-flight cap, tick lock, cheaper tick, explainable denial | `server/storage/db.ts` (~1604–1660), `mem.ts` (~863), `ai-engine.ts` (`launchAttack`), `server/dev/routes.ts` (`enemy`), new pure `shared/aiPolicy.ts` | none expected (see status above) | write; local gates; owner approves numbers | B, C, AI-02 step 1 |
| AI-02 | Human protection and faction immunity (more urgent: protection is off by default; defenders without built defence cannot win): new-player, defeat-recovery, repeat-target, last-parcel, same-faction | `server/engine/ai/humanProtection.ts`, `reconquest.ts`, `shared/aiGovernance.ts` | none expected | write | — (step 1 first) |
| AI-03 | Paid AI Officers and deployment authority; compare iron/fuel/crystal vs earned ASCEND | `shared/personalCommander.ts` (`commandAuthority`, line 65), `db.ts` | additive columns/table | **financial-adjacent: owner approval each time**; no real ASCEND debit without it | AI-01, F |
| AI-04 | Progressive acquisition cost, spacing, adjacency, reserve | `ai-civilization.ts` (`mayExpand`), `ai-expansion.ts` | none | write | D |
| AI-05 | Global and per-faction ownership limits; freeze above limit; preserve existing land | `ai-civilization.ts` | none | write | AI-04 |
| AI-06 | AI economic ledger with exact conservation tests | new `server/storage/aiLedger.ts` | additive table | write; no wallets, no chain | F |
| AI-07 | Faction personalities and explainable decision score; "do nothing" | `ai-engine.ts`, `shared/factionIdentity.ts` | none | write | E, AI-06 |
| AI-08 | Diplomacy and persistent faction memory (PostgreSQL authoritative) | new `server/storage/aiMemory.ts` | additive tables | write; privacy tests | G |
| AI-09 | Faction intelligence dashboard (client) | `client/src/components/game/…` | none | UI; browser evidence | AI-06, AI-08 |
| AI-10 | Commander faction questions from attributable data | `server/commander/*` | none | read-only data; privacy tests | AI-09 |

Every PR must state: files, reused code, DB change, compatibility, tests, rollback (flag off +
revert), performance impact, migration risk, conflicts with active contributors (notably AI-01 and AI-02 on
war and battle files), and the owner decision it needs.

Read-only MCP tools (`faction_census` … `ai_world_health`) are a **proposal** in the research spec;
none exist today. They are implemented only after the data they read exists (after AI-06/AI-08),
as a separate unit, with no write-capable tools.

## 6. The 22 invariants → where each is proven

Failing-first tests; database tests use explicitly disposable local databases only
(`docs/DATABASE_TEST_ISOLATION.md`). The owner's playtest database is never used destructively.

| # | Invariant | Unit |
|---|---|---|
| 1–2, 4–5 | No attack without a purchased, unlocked Officer; none during faction cooldown; none duplicated | AI-01 (+AI-03 for Officers) |
| 3, 9, 10, 19 | Resources suffice; no hidden creation; no negative balance; every economic event has a ledger entry | AI-06 |
| 6–8 | No attack on protected, same-faction or last-parcel human | AI-02 |
| 11–13 | Individual cap, global cap, no duplicate expansion charge | AI-04/05 |
| 14 | No ownership transfer from an ordinary main-plot raid | AI-01 regression (behavior already shipped by #338; keep as a guard) |
| 15 | No simulated-missile damage | already structural in #337 (no API calls); guarded by `script/guards/missileDrillCosmetic.spec.ts` (#348) |
| 16, 22 | No private memory leakage; no authorization from AI-generated text | AI-08, AI-10 |
| 17–18 | No cooldown reset or duplicate settlement after restart/recovery | AI-01 |
| 20 | No loss of existing player territory | AI-02, AI-05 |
| 21 | No database operation against an unverified environment | all (existing isolation harness) |

Concurrency (duplicate workers, interrupted transactions, lost acknowledgements) is exercised in
the simulation lab first, then reproduced as database tests in AI-01 and AI-06.

## 7. Boundaries that never change in this workstream

No hosted database writes; no external paid resources; no new Upstash provisioning; no blockchain
transaction; no wallet signing; no secret rotation; no merge of application changes by research
agents; PostgreSQL is the only authoritative record (Redis and QStash are never the sole record);
vector retrieval and any LLM may suggest but never authorize, mint, reset a cooldown or grant
ownership; AI factions never read private Commander memories, wallets or admin data. AI missile
drills (#337) stay cosmetic and separate from live engagements and battle records.

## 8. Owner decisions needed (nothing proceeds on these by default)

1. Pilot numbers (cooldowns, 1,050 / 3,150 caps, Officer cost 100 iron / 50 fuel / 10 crystal) — approve, change, or run as simulation only.
2. Officers bought with resources vs earned ASCEND (AI-03 is financial-adjacent).
3. Whether AI should earn ASCEND, and at what emission (Phase F answers; the owner decides).
4. Whether existing AI land above a cap may ever be reduced (this plan says never; preserve and freeze).
5. Sequencing: done. #338, #342, #345, #346, #347 and #348 are merged; AI-02 step 1 is next, then AI-01.
6. Whether the research workspace may later publish a sanitized summary.
7. **Approved 2026-12-25 (option b); merged as #346 (`8de60fb`).** Faction memory persistence (Phase G): an append-only `faction_membership_history` table (recommended; also gives AI-01/AI-02 an exact membership-at-the-time source) or an `ai_faction_memories` table written at battle resolution. Both are additive migrations. Migration `0024` was applied to the local playtest database after a verified backup (14 baseline rows, one per human faction member); the local server was restarted on the merged code so joins and leaves are recorded from then on.
8. **Approved 2026-12-25.** Faction memory parameters: 24 h half-life, 120 h horizon, weights 16 (raid lost) and 4 (raid repelled).
9. **Approved 2026-12-25.** Target-choice terms (Phase H): fatigue 0.05 per own attack on a target in 24 h, human-first penalty 0.5, retaliation capped at 4 lost raids' worth.

## 9. Risks

| Risk | Mitigation |
|---|---|
| World goes silent under a 12 h Officer lock | simulate before choosing; cooldown classes per action type |
| AI economy cannot fund Officers (KRONOS holds 5 iron today) | simulate affordability; never grant free Officers |
| Mem-store and DB-store divergence | policy lives in one pure module used by both; do not unify the stores |
| Merge conflicts between AI-01 and AI-02 (`launchAttack`) | AI-01 starts after AI-02 step 1 merges, or stacks on it |
| Single-seed conclusions | multiple seeds; record seeds, hashes, runtime versions |
| Research leaks private material | sanitized specs only; scan before any publication |

## 10. Done means

Per unit: failing-first tests green, `pnpm verify:full` PASS on the exact head, browser evidence for
UI units, flag default OFF, rollback documented, PLAY / SEE / RELIABILITY reported. For the whole
workstream: the research package is committed, bundled and restore-tested; every integration PR
that landed is traceable to a research exit criterion; nothing was claimed beyond its evidence.
