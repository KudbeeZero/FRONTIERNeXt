# Commander Genesis integration readiness checklist

Reusable gate for moving the isolated math into FRONTIER. Use only after the application checkout owner releases it and a PR slot is available. Re-read current project instructions and refresh `FRESHNESS_REGISTER.md` first. This checklist does not authorize merge, deployment, or modifier activation.

## 1. Ownership and source freshness

- [ ] Confirm the current branch, HEAD, worktree status, upstream, live `main` SHA, open PR count, and current PR head/base SHAs.
- [ ] Confirm Claude has explicitly released application editing ownership and the target PR slot is open.
- [ ] Read repository `AGENTS.md`, applicable Frontier skills, and current PR rules. Resolve conflicts in favor of current owner instructions.
- [ ] Check current review threads and Actions status for the exact target SHA. A green run on an older SHA does not count.
- [ ] Preserve all other agents' and pre-existing untracked work. Do not create a worktree, branch, third PR, or duplicate monitor.
- [ ] Record the intended file list and scope before editing. Keep this work server-side math, persistence, or UI as separately reviewable units.

## 2. Math contract and deterministic parity

- [ ] Keep canonical trait order `INT,LDR,AGG,LOY,ADP,ENG,LOG,DIP,TAC,RES` stable.
- [ ] Validate exactly ten integer values, each in `[10,90]`, with total exactly `500`.
- [ ] Validate all five archetype templates and bias vectors sum to `500` and `0`, respectively.
- [ ] Normalize Guardian to Sentinel as an alias; do not create a sixth archetype or derive archetype from legacy Commander tier.
- [ ] Generate production seeds only on the server from cryptographic randomness; reject client-supplied seeds.
- [ ] Preserve generator versioning, domain separator, byte order, pair order, hashing, and integer rounding exactly.
- [ ] Run the Python reference suite and TypeScript acceptance vectors. Compare all fixture outputs and the complete deterministic corpus hashes.
- [ ] Test invalid vector lengths, non-integers, bounds, totals, unknown archetypes, and seed lengths.
- [ ] Test that evolution is zero-sum and enforces monthly/prestige per-trait movement caps, both bounds, and total budget.
- [ ] Keep trait modifier functions unused by gameplay. If later proposed, require a separate design review and failing-first tests for every affected gameplay path.

## 3. Persistence and API safety

- [ ] Agree on the schema/version and original/current DNA fields before a migration is written.
- [ ] Make Commander genesis creation idempotent: retries for one Commander return the same persisted profile and never reroll.
- [ ] Keep any reproducibility seed server-only. Confirm API responses, logs, telemetry, and client bundles do not expose it.
- [ ] Add transactional enforcement for evolution counters, budget, range, and zero-sum transfer.
- [ ] Preserve legacy Commander reads: existing tier and identity remain intact; DNA state is explicitly unseeded until a deliberate migration or user-facing policy exists.
- [ ] Add failing-first route/storage tests for creation retry, concurrent creation, legacy rows, invalid payloads, and transaction rollback.
- [ ] Run database tests only against an explicitly disposable database. Never point them at the local game database or a shared/deployed environment.
- [ ] Review auth and ownership checks on every new read/write route. Do not weaken authentication.

## 4. UI and visual evidence — PLAY / SEE

- [ ] Show the profile only from authoritative persisted data; clearly distinguish unseeded legacy Commanders.
- [ ] Keep legacy battle tier separate from DNA archetype in labels, APIs, and storage.
- [ ] Show the 500-point budget and trait values without implying inactive modifiers affect gameplay.
- [ ] Capture the actual browser rendering at desktop and 390×844 mobile, with the exact build SHA and test account type recorded.
- [ ] Include a before/after or side-by-side view and a short interaction recording if the user-facing change is visual.
- [ ] Check keyboard access, labels, narrow viewport overflow, loading, empty/unseeded state, and API failure state.
- [ ] Do not claim visual success from unit tests or static mock screenshots alone.

## 5. Reliability and integration proof

- [ ] Run focused failing-first tests first, then the prescribed client/server/database suites one at a time.
- [ ] Run `corepack pnpm run check` from the approved app directory.
- [ ] Run `corepack pnpm run test:server` and/or client suite for changed surfaces. Record exact command and counts.
- [ ] Restore `client/src/components/mission-control/` with the repository-required procedure if a suite rewrites it; check for a running Git process before touching any lock.
- [ ] Verify exact-SHA CI is green after the final push is explicitly approved. Codex must not push or merge under this checklist.
- [ ] Confirm no generated fixture drift, secret material, unintended dependencies, unrelated files, or gameplay behavior changes.
- [ ] List untested conditions plainly, including LocalNet/chain behavior if not actually run.

## 6. Security and release boundary

- [ ] No mainnet, real funds, production database, paid service, or deployment is used.
- [ ] Never print or commit `.env`, wallet files, mnemonics, tokens, server seeds, or `artifacts/frontier-al/.local/` contents.
- [ ] Keep DNA math and modifiers out of combat, battle resolution, economy, mining, ASCEND, building, and other gameplay paths unless a separately authorized design explicitly covers them.
- [ ] Do not merge. Any funds-adjacent work retains its independent required review and mainnet gates.
- [ ] End with a concrete summary of changed files, test results, visual evidence, freshness, remaining gaps, and the next owner decision.
